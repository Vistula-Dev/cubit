import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'
import type { ConversationService } from '../../../src/main/conversations/ConversationService.ts'
import { PersistenceService } from '../../../src/main/persistence/PersistenceService.ts'
import { currentBranch } from '../../../src/main/repository/git.ts'
import {
  conversationReplySchema,
  type Conversation,
  type ConversationReply,
  type ConversationRequest
} from '../../../src/shared/conversations.ts'
import { projectSchema } from '../../../src/shared/projects.ts'
import { createConversationService } from '../../support/conversationService.ts'
import {
  completeCurrentTurn,
  createFakeRuntime,
  type FakeRuntime,
  type FakeRuntimeOptions
} from '../../support/fakeRuntime.ts'
import { temporaryRepository } from '../../support/temporaryRepository.ts'
import { waitFor } from '../../support/waitFor.ts'

type SendRequest = Extract<ConversationRequest, { action: 'send' }>
type SendDetails = Partial<
  Pick<SendRequest, 'permission' | 'branch' | 'checkoutBranch' | 'confirmUnownedBranch'>
>

interface Harness {
  cwd: string
  git: (...args: string[]) => Promise<string>
  runtime: FakeRuntime
  service: ConversationService
  /** Sends a message in a new Conversation, or in the one named by its ID. */
  send: (
    prompt: string,
    details?: SendDetails,
    conversationId?: string
  ) => Promise<ConversationReply<'send'>>
  conversations: () => Promise<number>
  /** Ends the Turn of a Conversation and waits until its changes are recorded. */
  finish: (conversation: Conversation) => Promise<void>
}

/** A Project on `main` whose `spike/tray` contains one more commit. */
async function createHarness(
  t: TestContext,
  runtimeOptions?: FakeRuntimeOptions
): Promise<Harness> {
  // Runs before the repository is removed, because the service still records changes there.
  let close = async (): Promise<void> => {}
  t.after(() => close())
  const { cwd, git, write, commit } = await temporaryRepository(t)
  await write('notes.txt', 'main')
  await commit('first')
  await git('switch', '-c', 'spike/tray')
  await write('notes.txt', 'tray')
  await commit('tray')
  await git('switch', 'main')
  const data = await mkdtemp(join(tmpdir(), 'cubit-checkout-'))
  const project = projectSchema.parse({
    id: randomUUID(),
    name: 'Project',
    description: '',
    color: 'var(--color-project-1)',
    repositoryLocation: cwd
  })
  const persistence = new PersistenceService(data)
  await persistence.update((state) => ({ ok: true, value: { ...state, projects: [project] } }))
  const runtime = createFakeRuntime(runtimeOptions)
  const service = createConversationService({
    persistence,
    executionDirectory: async () => cwd,
    connect: async () => ({ process: runtime.process, model: 'test-model' })
  })
  close = async () => {
    // The fake never answers an interruption, which the service would wait for.
    runtime.startCalls.forEach(({ threadId }, index) =>
      completeCurrentTurn(runtime, threadId, `turn-${index + 1}`)
    )
    await runtime.process.stop()
    await service.flush()
    await rm(data, { recursive: true, force: true, maxRetries: 3 })
  }
  return {
    cwd,
    git,
    runtime,
    service,
    send: async (prompt, details = {}, conversationId) => {
      const request: SendRequest = {
        action: 'send',
        ...(conversationId ? { conversationId } : { projectId: project.id }),
        prompt,
        permission: 'allowSafe',
        ...details
      }
      return conversationReplySchema(request).parse(await service.request(request))
    },
    conversations: async () => {
      const reply = await service.request({ action: 'list', projectId: project.id })
      assert.ok(reply.ok)
      return reply.conversations.length
    },
    finish: async ({ id, provider: { threadId, turnId } }) => {
      completeCurrentTurn(runtime, threadId!, turnId!)
      await waitFor(async () => {
        const reply = await service.request({ action: 'read', conversationId: id })
        return reply.ok && reply.conversation?.status === 'completed'
      })
      await service.settled(id)
    }
  }
}

function started(reply: ConversationReply<'send'>): Conversation {
  assert.ok(reply.ok, reply.ok ? '' : reply.error)
  return reply.conversation
}

test('a message asks before it uses a checkout that was switched outside Cubit', async (t) => {
  const { cwd, git, send, conversations, runtime } = await createHarness(t)
  await git('switch', 'spike/tray')
  const seen = { branch: 'main', checkoutBranch: 'main' }
  assert.deepEqual(await send('Edit', seen), {
    ok: false,
    error: 'The checkout is now on spike/tray.',
    refusal: {
      kind: 'confirmBranch',
      moved: true,
      currentBranch: 'spike/tray',
      branch: 'main',
      canContinue: true
    }
  })
  assert.equal(await currentBranch(cwd), 'spike/tray')
  assert.equal(await conversations(), 0)
  assert.equal(runtime.startCalls.length, 0)

  // A read-only Turn takes the branch from a temporary copy instead.
  started(await send('Read', { ...seen, permission: 'restricted' }))
  assert.notEqual(runtime.startCalls[0].cwd, cwd)
  assert.equal(await currentBranch(cwd), 'spike/tray')
})

test('a second Conversation cannot write or switch the checkout until the first has ended', async (t) => {
  const { cwd, send, conversations, finish, runtime } = await createHarness(t)
  const first = started(await send('Startup research'))
  const refused = {
    ok: false,
    error: 'Startup research is working here.',
    refusal: { kind: 'checkoutBusy', conversation: { id: first.id, title: 'Startup research' } }
  }
  assert.deepEqual(await send('Edit'), refused)
  assert.deepEqual(await send('Edit', { branch: 'spike/tray' }), refused)
  assert.equal(await currentBranch(cwd), 'main')
  assert.equal(await conversations(), 1)
  started(await send('Read', { permission: 'restricted' }))
  assert.equal(runtime.startCalls.length, 2)

  await finish(first)
  started(await send('Edit'))
})

test('the branch stays while another Conversation reads the checkout', async (t) => {
  const { cwd, send, finish } = await createHarness(t)
  const reader = started(await send('Startup research', { permission: 'restricted' }))
  const switching = { branch: 'spike/tray', checkoutBranch: 'main' }
  const reply = await send('Edit', switching)
  assert.equal(reply.ok ? null : reply.refusal?.kind, 'checkoutBusy')
  assert.equal(await currentBranch(cwd), 'main')
  await finish(reader)
  started(await send('Edit', switching))
  assert.equal(await currentBranch(cwd), 'spike/tray')
})

test('a Turn that cannot start leaves the checkout on its branch', async (t) => {
  const { cwd, send, conversations } = await createHarness(t, {
    startTurn: () => {
      throw new Error('refused')
    }
  })
  const missing = await send('$missing-skill Edit', { branch: 'spike/tray' })
  assert.match(missing.ok ? '' : missing.error, /missing-skill is missing/)
  assert.equal(await currentBranch(cwd), 'main')
  assert.equal(await conversations(), 0)

  assert.equal((await send('Edit', { branch: 'spike/tray' })).ok, false)
  assert.equal(await currentBranch(cwd), 'main')
})

test('a switch that Git refuses names the changed files', async (t) => {
  const { cwd, send } = await createHarness(t)
  await writeFile(join(cwd, 'notes.txt'), 'mine')
  assert.deepEqual(await send('Edit', { branch: 'spike/tray' }), {
    ok: false,
    error: 'Switching to spike/tray would overwrite your local changes. Commit or move them first.',
    refusal: { kind: 'localChanges', branch: 'spike/tray', files: ['notes.txt'] }
  })
})
