import {
  operationRequestSchema,
  type OperationReply,
  type OperationsChangedEvent
} from '../../shared/operationReceipt.ts'
import { answerRequest } from '../answerRequest.ts'
import type { TrustedIpc } from '../TrustedIpc.ts'
import type { OperationReceipts } from './OperationReceipts.ts'

export function answerOperations(
  receipts: OperationReceipts,
  input: unknown
): Promise<OperationReply> {
  return answerRequest(
    operationRequestSchema,
    input,
    { invalid: 'Invalid operation request.', failed: 'The operation could not be completed.' },
    async (request): Promise<OperationReply> => {
      switch (request.action) {
        case 'list':
          return { ok: true, receipts: await receipts.list(request) }
        case 'check':
          return { ok: true, receipt: await receipts.check(request.id) }
        case 'retry':
          return { ok: true, receipt: await receipts.retry(request.id) }
        case 'dismiss':
          await receipts.dismiss(request.id)
          return { ok: true }
      }
    }
  )
}

export function registerOperations(ipc: TrustedIpc, receipts: OperationReceipts): void {
  receipts.subscribe((list) =>
    ipc.broadcast('operations:changed', { receipts: list } satisfies OperationsChangedEvent)
  )
  ipc.handle('operations:request', (input) => answerOperations(receipts, input))
}
