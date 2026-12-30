import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { z } from 'zod'
import {
  operationReceiptSchema,
  operationRemoteSchema,
  type OperationFilter,
  type OperationKind,
  type OperationPush,
  type OperationReceipt,
  type OperationRemote
} from '../../shared/operationReceipt.ts'
import { redactDiagnostic } from '../diagnostics/redact.ts'
import { AtomicJsonFile } from '../persistence/AtomicJsonFile.ts'
import { persistenceFailure } from '../persistence/SavedState.ts'
import { persistenceSchemaVersionSchema } from '../persistence/schemas.ts'
import { reportUnexpectedError, UserFacingError, userMessage } from '../UserFacingError.ts'

const schemaVersion = { major: 1, minor: 0 }
const documentSchema = z
  .object({
    schemaVersion: persistenceSchemaVersionSchema,
    savedAt: z.iso.datetime().optional(),
    receipts: z.array(operationReceiptSchema)
  })
  .strict()
type OperationDocument = z.infer<typeof documentSchema>

const confirmedRetentionMs = 30 * 24 * 60 * 60 * 1000

export type OperationInput = Pick<
  OperationReceipt,
  'kind' | 'effect' | 'projectId' | 'workItemId' | 'destination' | 'push'
>

/** How a write ended. A timeout or a lost answer after sending is `unknown`, never `failed`. */
export type OperationResult =
  | { state: 'confirmed'; remote: OperationRemote | null }
  | { state: 'failed' | 'unknown'; error: string }

/** What a check read. For an edit, `notFound` means that the remote value did not change. */
export type OperationCheck =
  { outcome: 'found'; remote: OperationRemote | null } | { outcome: 'notFound' | 'unavailable' }

/** The integration that performs one kind of write. */
export interface OperationOwner {
  /** Only reads from the service. */
  check: (receipt: OperationReceipt) => Promise<OperationCheck>
  /** Sends the write again. The receipt is already `requested` and is settled with the result. */
  retry: (receipt: OperationReceipt) => Promise<OperationResult>
}

/** Names and errors can quote an address with credentials, which must not be stored. */
function storableText(text: string, limit: number): string {
  return String(redactDiagnostic(text)).slice(0, limit)
}

/** Null when the address may not be stored: the outcome matters more than its link. */
function storableRemote(remote: OperationRemote | null): OperationRemote | null {
  if (!remote) return null
  const { data } = operationRemoteSchema.safeParse({
    label: storableText(remote.label, 500),
    url: redactDiagnostic(remote.url)
  })
  return data ?? null
}

function settled(receipt: OperationReceipt, result: OperationResult): OperationReceipt {
  // An answer that arrives late must not put a shown result in doubt.
  if (receipt.state === 'confirmed') return receipt
  if (result.state === 'confirmed')
    return {
      ...receipt,
      state: 'confirmed',
      confirmedAt: new Date().toISOString(),
      error: null,
      remote: storableRemote(result.remote)
    }
  return { ...receipt, state: result.state, error: storableText(result.error, 300) || null }
}

function checked(receipt: OperationReceipt, check: OperationCheck): OperationReceipt {
  switch (check.outcome) {
    case 'found':
      return settled(receipt, { state: 'confirmed', remote: check.remote })
    case 'notFound':
      return settled(receipt, {
        state: 'failed',
        error: 'The service does not have this change. You can try again.'
      })
    case 'unavailable':
      return settled(receipt, {
        state: 'unknown',
        error: 'The service could not be reached, so the outcome is still unknown.'
      })
  }
}

/** Refuses a request that could repeat a write whose outcome is open. */
function assertSendable({ state }: OperationReceipt): void {
  if (state === 'unknown')
    throw new UserFacingError('The outcome is unknown. Check it before trying again.')
  if (state === 'requested') throw new UserFacingError('This operation is still being sent.')
  if (state === 'confirmed') throw new UserFacingError('This operation is already confirmed.')
}

function receiptById(receipts: OperationReceipt[], id: string): OperationReceipt {
  const receipt = receipts.find((candidate) => candidate.id === id)
  if (!receipt) throw new UserFacingError('This operation is no longer recorded.')
  return receipt
}

function retained(receipts: OperationReceipt[]): OperationReceipt[] {
  const oldest = Date.now() - confirmedRetentionMs
  return receipts.filter(
    ({ state, confirmedAt }) =>
      state !== 'confirmed' || !confirmedAt || Date.parse(confirmedAt) >= oldest
  )
}

/** Records every write to a remote service, so that a lost answer never leads to a second one. */
export class OperationReceipts {
  private readonly file: AtomicJsonFile<OperationDocument>
  private readonly owners = new Map<OperationKind, OperationOwner>()
  private readonly listeners = new Set<(receipts: OperationReceipt[]) => void>()
  private receipts: OperationReceipt[] | undefined
  private queue: Promise<unknown> = Promise.resolve()

  constructor(directory: string) {
    this.file = new AtomicJsonFile(
      join(directory, 'integrations'),
      'operations.json',
      documentSchema,
      schemaVersion
    )
  }

  registerOwner(kind: OperationKind, owner: OperationOwner): void {
    this.owners.set(kind, owner)
  }

  subscribe(listener: (receipts: OperationReceipt[]) => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  /** Saves the operation. It must not be sent before `requested` has resolved. */
  async begin(input: OperationInput): Promise<OperationReceipt> {
    const receipt: OperationReceipt = {
      ...input,
      destination: storableText(input.destination, 500),
      id: randomUUID(),
      state: 'saved',
      savedAt: new Date().toISOString(),
      requestedAt: null,
      confirmedAt: null,
      error: null,
      remote: null
    }
    await this.update((receipts) => [...receipts, receipt])
    return receipt
  }

  /**
   * Call right before sending. Refuses while an earlier request may have done the same. `push`
   * replaces what is known about a push.
   */
  requested(id: string, push?: OperationPush): Promise<OperationReceipt> {
    return this.change(id, (receipt) => {
      assertSendable(receipt)
      return {
        ...receipt,
        state: 'requested',
        requestedAt: new Date().toISOString(),
        error: null,
        ...(push ? { push } : {})
      }
    })
  }

  /**
   * Call once for each request. A late answer to an earlier request would be taken for the answer
   * to the current one.
   */
  settle(id: string, result: OperationResult): Promise<OperationReceipt> {
    // The request has ended even if that cannot be saved. After a restart it is unknown again.
    return this.change(id, (receipt) => settled(receipt, result), true)
  }

  async list(filter: OperationFilter = {}): Promise<OperationReceipt[]> {
    const receipts = await this.enqueue(() => this.load())
    return retained(receipts).filter(
      ({ projectId, workItemId }) =>
        (!filter.projectId || projectId === filter.projectId) &&
        (!filter.workItemId || workItemId === filter.workItemId)
    )
  }

  /** Reads from the service whether an operation with an unknown outcome was done. */
  async check(id: string): Promise<OperationReceipt> {
    const receipt = await this.find(id)
    if (receipt.state !== 'unknown') return receipt
    const owner = this.owner(receipt.kind)
    const result = await owner.check(receipt).catch((error: unknown): OperationCheck => {
      reportUnexpectedError(error)
      return { outcome: 'unavailable' }
    })
    return this.change(id, (current) =>
      // An answer or a newer request since then makes this result outdated.
      current.state === 'unknown' && current.requestedAt === receipt.requestedAt
        ? checked(current, result)
        : current
    )
  }

  async retry(id: string): Promise<OperationReceipt> {
    const owner = this.owner((await this.find(id)).kind)
    const receipt = await this.requested(id)
    const result = await owner.retry(receipt).catch((error: unknown): OperationResult => ({
      state: 'unknown',
      error: userMessage(error, 'The answer of the service was lost.')
    }))
    return this.settle(id, result)
  }

  async dismiss(id: string): Promise<void> {
    await this.update((receipts) => {
      if (receipts.find((receipt) => receipt.id === id)?.state === 'requested')
        throw new UserFacingError('This operation is still being sent.')
      return receipts.filter((receipt) => receipt.id !== id)
    })
  }

  /** Waits for the changes that are being saved. */
  async flush(): Promise<void> {
    await this.queue
  }

  private owner(kind: OperationKind): OperationOwner {
    const owner = this.owners.get(kind)
    if (!owner) throw new UserFacingError('This operation cannot be checked or sent again.')
    return owner
  }

  private async find(id: string): Promise<OperationReceipt> {
    return receiptById(await this.list(), id)
  }

  private async change(
    id: string,
    change: (receipt: OperationReceipt) => OperationReceipt,
    keepUnsaved = false
  ): Promise<OperationReceipt> {
    let changed: OperationReceipt | undefined
    await this.update((receipts) => {
      const current = receiptById(receipts, id)
      const next = (changed = change(current))
      return next === current
        ? receipts
        : receipts.map((receipt) => (receipt === current ? next : receipt))
    }, keepUnsaved)
    return changed!
  }

  /** Saves a change before anyone can see it. `keepUnsaved` shows it even if saving fails. */
  private update(
    change: (receipts: OperationReceipt[]) => OperationReceipt[],
    keepUnsaved = false
  ): Promise<void> {
    return this.enqueue(async () => {
      const current = await this.load()
      const next = change(current)
      if (next === current) return
      const receipts = retained(next)
      const saved = await this.file.write({ schemaVersion, receipts })
      if (saved.ok || keepUnsaved) {
        this.receipts = receipts
        for (const listener of this.listeners) listener(receipts)
      }
      if (!saved.ok) throw persistenceFailure(saved.error)
    })
  }

  private enqueue<T>(operation: () => Promise<T>): Promise<T> {
    const result = this.queue.then(operation)
    this.queue = result.catch(() => undefined)
    return result
  }

  private async load(): Promise<OperationReceipt[]> {
    if (this.receipts) return this.receipts
    const saved = await this.file.read({ schemaVersion, receipts: [] })
    if (!saved.ok) throw persistenceFailure(saved.error)
    // Nothing was sent since the start, so Cubit closed before these requests were answered.
    this.receipts = saved.value.receipts.map((receipt) =>
      receipt.state === 'requested'
        ? settled(receipt, {
            state: 'unknown',
            error: 'Cubit closed before the service answered.'
          })
        : receipt
    )
    return this.receipts
  }
}
