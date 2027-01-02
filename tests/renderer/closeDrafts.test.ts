import assert from 'node:assert/strict'
import test from 'node:test'
import type { TabGuard } from '../../src/renderer/src/components/workbench/tabContext.tsx'
import {
  applyCloseChoices,
  collectCloseDrafts,
  countChoices,
  groupCloseDrafts,
  localSaveChoices,
  saveLocalDrafts,
  type CloseDraft,
  type GuardedTab
} from '../../src/renderer/src/components/workbench/closeDrafts.ts'

const calls: string[] = []

function guarded(
  tabId: string,
  name: string,
  type: ReturnType<TabGuard['describe']>['type'],
  options: Partial<TabGuard> & { shared?: boolean } = {}
): GuardedTab {
  const { shared, ...guard } = options
  const record = (action: string) => async (): Promise<null> => {
    calls.push(`${action} ${name}`)
    return null
  }
  return {
    tabId,
    key: type,
    guard: {
      dirty: true,
      describe: () => ({ id: `${type}:${name}`, name, type, changes: [], shared }),
      save: record('save'),
      keep: record('keep'),
      discard: () => void calls.push(`discard ${name}`),
      ...guard
    }
  }
}

function fiveDrafts(): CloseDraft[] {
  return collectCloseDrafts([
    guarded('a', 'Sign in', 'Work Item', { shared: true }),
    guarded('message', 'Fix it', 'Unsent message', { save: undefined }),
    guarded('b', 'Sign out', 'Work Item', { shared: true }),
    guarded('project', 'Cubit', 'Project', { saveIssue: () => 'Project name is required' }),
    guarded('task', 'Imported', 'Tracker change', { uploadTo: 'ClickUp' }),
    guarded('new', 'Search', 'New Work Item', { creates: true })
  ])
}

const keepViews = async (tabs: { tabId: string }[]): Promise<null> => {
  calls.push(`store ${tabs.map(({ tabId }) => tabId).join(',')}`)
  return null
}

test('drafts are grouped by type and a draft shared by several views is listed once', () => {
  const drafts = collectCloseDrafts([
    guarded('a', 'Sign in', 'Work Item', { shared: true }),
    guarded('m', 'Hello', 'Unsent message'),
    guarded('b', 'Sign in', 'Work Item', { shared: true }),
    // Views of a Project hold separate drafts.
    guarded('c', 'Cubit', 'Project'),
    guarded('d', 'Cubit', 'Project'),
    guarded('e', 'Sign out', 'Work Item', { shared: true })
  ])
  assert.deepEqual(
    groupCloseDrafts(drafts).map(({ type, drafts }) => [
      type,
      drafts.map(({ description, tabIds }) => [description.name, tabIds])
    ]),
    [
      [
        'Work Item',
        [
          ['Sign in', ['a', 'b']],
          ['Sign out', ['e']]
        ]
      ],
      ['Unsent message', [['Hello', ['m']]]],
      [
        'Project',
        [
          ['Cubit', ['c']],
          ['Cubit', ['d']]
        ]
      ]
    ]
  )
})

test('each draft offers only the choices that apply to it', () => {
  assert.deepEqual(
    fiveDrafts().map(({ choices }) => choices),
    [
      ['save', 'keep', 'discard', 'open'],
      ['keep', 'discard', 'open'],
      ['save', 'keep', 'discard', 'open'],
      ['keep', 'discard', 'open'],
      ['keep', 'discard', 'open', 'upload'],
      ['keep', 'discard', 'open']
    ]
  )
})

test('saving all locally keeps unfinished work and never uploads, sends or creates', () => {
  const drafts = [
    ...fiveDrafts(),
    ...collectCloseDrafts([
      guarded('sending', 'Go', 'Message being sent', { save: undefined, keep: undefined })
    ])
  ]
  const choices = localSaveChoices(drafts)
  assert.deepEqual(
    drafts.map(({ key }) => choices[key]),
    ['save', 'keep', 'save', 'keep', 'keep', 'keep', 'open']
  )
  assert.deepEqual(countChoices(drafts, choices), {
    save: 2,
    keep: 4,
    discard: 0,
    upload: 0,
    open: 1,
    undecided: 0
  })
  assert.equal(countChoices(drafts, {}).undecided, 7)
})

test('applying stores kept views after discarding, and leaves open tabs out of the close', async () => {
  calls.length = 0
  const drafts = fiveDrafts()
  const [first, message, second, project, task, created] = drafts.map(({ key }) => key)
  const result = await applyCloseChoices(
    drafts,
    {
      [first]: 'save',
      [message]: 'keep',
      [second]: 'keep',
      [project]: 'open',
      [task]: 'keep',
      [created]: 'discard'
    },
    keepViews
  )
  assert.deepEqual(calls, [
    'keep Fix it',
    'keep Sign out',
    'keep Imported',
    'keep Cubit',
    'save Sign in',
    'store message,task',
    'discard Search'
  ])
  assert.equal(result.error, null)
  assert.deepEqual([...result.outcome.open], ['project'])
  assert.deepEqual([...result.outcome.kept], ['message', 'task'])
})

test('a stored view leaves out a discarded draft, while other discards wait until it is stored', async () => {
  calls.length = 0
  const drafts = collectCloseDrafts([
    guarded('idea', 'Hello', 'Unsent message'),
    guarded('idea', 'Passkeys', 'Specification'),
    guarded('project', 'Cubit', 'Project')
  ])
  const [message, specification, project] = drafts.map(({ key }) => key)
  const choices = { [message]: 'keep', [specification]: 'discard', [project]: 'discard' } as const
  const failed = await applyCloseChoices(drafts, choices, async () => 'The disk is full.')
  assert.equal(failed.error, 'The disk is full.')
  assert.deepEqual(failed.settled, [specification])
  assert.deepEqual(calls, ['keep Hello', 'discard Passkeys'])
})

test('a breakdown is saved before the Specification revision that replaces its editor', async () => {
  calls.length = 0
  const drafts = collectCloseDrafts([
    guarded('idea', 'Spec', 'Specification'),
    guarded('idea', 'Tickets', 'Task breakdown')
  ])
  await applyCloseChoices(drafts, localSaveChoices(drafts), keepViews)
  assert.deepEqual(calls, ['save Tickets', 'save Spec'])
})

test('a failure names its record, discards nothing and does not repeat finished work', async () => {
  calls.length = 0
  const drafts = collectCloseDrafts([
    guarded('a', 'Sign in', 'Work Item', { shared: true }),
    guarded('t', 'Imported', 'Tracker change', {
      uploadTo: 'ClickUp',
      save: async () => 'ClickUp could not be reached'
    }),
    guarded('p', 'Cubit', 'Project')
  ])
  const [save, upload, discard] = drafts.map(({ key }) => key)
  const result = await applyCloseChoices(
    drafts,
    { [save]: 'save', [upload]: 'upload', [discard]: 'discard' },
    keepViews
  )
  assert.equal(result.error, 'Imported: ClickUp could not be reached')
  assert.deepEqual([...result.settled], [save])
  assert.deepEqual(calls, ['save Sign in'])
})

test('Save All saves only complete local edits and names every skipped draft', async () => {
  calls.length = 0
  const message = await saveLocalDrafts(fiveDrafts())
  assert.deepEqual(calls, ['save Sign in', 'save Sign out'])
  assert.equal(message, 'Not saved: Fix it · Cubit: Project name is required · Imported · Search')
})

test('Save All keeps an incomplete breakdown before a new specification rebuilds its editor', async () => {
  calls.length = 0
  const drafts = collectCloseDrafts([
    guarded('idea', 'Spec', 'Specification'),
    guarded('idea', 'Tickets', 'Task breakdown', { saveIssue: () => 'Incomplete' })
  ])
  assert.equal(await saveLocalDrafts(drafts), 'Not saved: Tickets: Incomplete')
  assert.deepEqual(calls, ['keep Tickets', 'save Spec'])
})
