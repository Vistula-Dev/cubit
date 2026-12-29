import assert from 'node:assert/strict'
import test from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import type { ConversationModelTarget } from '../../../src/shared/modelTargets.ts'
import type { ConversationSkillsEvent } from '../../../src/shared/conversations.ts'
import type { ConversationDependencies } from '../../../src/main/conversations/ConversationDependencies.ts'
import type { ConversationDirectories } from '../../../src/main/conversations/ConversationDirectories.ts'
import { SkillCatalog } from '../../../src/main/conversations/skills/SkillCatalog.ts'
import type {
  AgentRuntimeProcess,
  RuntimeMessageListener
} from '../../../src/main/providers/AgentRuntimeProcess.ts'
import { waitFor } from '../../support/waitFor.ts'

const target: ConversationModelTarget = { providerId: 'codex', modelId: 'model', effort: null }

interface CatalogFixture {
  catalog: SkillCatalog
  /** The directories that the runtime listed, in order. */
  listed: string[]
  mostListing: () => number
  events: ConversationSkillsEvent[]
  changed: string[]
  announce: () => void
}

/** A catalog whose scopes are named `<directory>:<name>`. */
function catalogFixture(
  supportsDelegation = async (): Promise<boolean> => true,
  onFirstList?: () => void
): CatalogFixture {
  const listeners: RuntimeMessageListener[] = []
  const listed: string[] = []
  const events: ConversationSkillsEvent[] = []
  const changed: string[] = []
  let listing = 0
  let mostListing = 0
  const process = {
    onMessage: (listener: RuntimeMessageListener) => {
      listeners.push(listener)
      return () => {}
    },
    supportsDelegation,
    listSkills: async (cwd: string) => {
      listed.push(cwd)
      if (listed.length === 1) onFirstList?.()
      mostListing = Math.max(mostListing, ++listing)
      await delay(5)
      listing--
      return [{ name: 'review', description: '', path: `${cwd}/SKILL.md`, enabled: true }]
    }
  } as unknown as AgentRuntimeProcess
  const catalog = new SkillCatalog(
    {
      connect: async () => ({ process }),
      emitSkills: (event: ConversationSkillsEvent) => events.push(event)
    } as unknown as ConversationDependencies,
    {
      forScope: async (scopeId: string) => scopeId.split(':')[0]
    } as unknown as ConversationDirectories,
    async (scopeId) => void changed.push(scopeId)
  )
  return {
    catalog,
    listed,
    mostListing: () => mostListing,
    events,
    changed,
    announce: () => listeners.forEach((listener) => listener({ method: 'skills/changed' }))
  }
}

test('a change announced before the first load is cached still refreshes that scope', async () => {
  const checking = Promise.withResolvers<void>()
  const release = Promise.withResolvers<void>()
  const { catalog, listed, changed, events, announce } = catalogFixture(async () => {
    checking.resolve()
    await release.promise
    return true
  })
  const loading = catalog.load('a:1', target)
  await checking.promise
  announce()
  release.resolve()
  await loading
  await waitFor(() => changed.length === 1)
  assert.deepEqual(listed, ['a', 'a'])
  assert.deepEqual(
    events.map(({ scopeId }) => scopeId),
    ['a:1']
  )
})

test('changed skills are read once per directory and target, for every scope that uses them', async () => {
  const { catalog, listed, events, changed, announce } = catalogFixture()
  for (const scope of ['a:1', 'a:2', 'a:3', 'b:1']) await catalog.load(scope, target)
  listed.length = 0
  announce()
  await waitFor(() => changed.length === 4)
  assert.deepEqual(listed.toSorted(), ['a', 'b'])
  assert.deepEqual(events.map(({ scopeId }) => scopeId).toSorted(), ['a:1', 'a:2', 'a:3', 'b:1'])
  assert.deepEqual(catalog.toolsFor(await catalog.load('a:2', target)), ['delegation'])
})

test('changes announced during a reload are read by one more reload', async () => {
  const { catalog, listed, changed, announce } = catalogFixture()
  await catalog.load('a:1', target)
  listed.length = 0
  // The first announcement starts a reload, and the others arrive while it runs.
  for (let change = 0; change < 5; change++) announce()
  await waitFor(() => changed.length === 2)
  await delay(30)
  assert.deepEqual(listed, ['a', 'a'])
})

test('changed skills of many directories are read a few at a time', async () => {
  const { catalog, mostListing, changed, announce } = catalogFixture()
  for (let index = 0; index < 20; index++) await catalog.load(`${index}:1`, target)
  announce()
  await waitFor(() => changed.length === 20)
  assert.ok(mostListing() > 1 && mostListing() <= 6, `${mostListing()} concurrent reads`)
})

test('a scope that is forgotten during a reload stays forgotten', async () => {
  const { catalog, events, changed, announce } = catalogFixture()
  await catalog.load('a:1', target)
  await catalog.load('a:2', target)
  announce()
  catalog.forget('a:1')
  await waitFor(() => changed.length > 0)
  await delay(30)
  assert.deepEqual([changed, events.map(({ scopeId }) => scopeId)], [['a:2'], ['a:2']])
})

test('a change during the initial read refreshes the newly loaded scope', async () => {
  const fixture = catalogFixture(undefined, () => fixture.announce())
  await fixture.catalog.load('a:1', target)
  await waitFor(() => fixture.changed.length > 0)
  assert.deepEqual(fixture.listed, ['a', 'a'])
  assert.deepEqual(
    fixture.events.map((event) => event.scopeId),
    ['a:1']
  )
})
