import assert from 'node:assert/strict'
import test from 'node:test'
import type { ConversationSummary } from '../../src/shared/conversations.ts'
import type { Idea } from '../../src/shared/ideas/ideas.ts'
import type { Project } from '../../src/shared/projects.ts'
import type { WorkItem } from '../../src/renderer/src/models/WorkItem.ts'
import {
  buildRecordSearchResults,
  recordSearchMode
} from '../../src/renderer/src/components/sidebar/search/recordSearchMode.ts'
import {
  openSearch,
  registerSearchOpener
} from '../../src/renderer/src/components/sidebar/search/searchModes.ts'
import {
  resolveSelectedKey,
  stepSelectedKey
} from '../../src/renderer/src/components/sidebar/search/searchSelection.ts'

const project = (id: string, name: string, description = ''): Project => ({
  id,
  name,
  description,
  color: '#ffffff',
  repositoryLocation: '/tmp/repo',
  commitInstructions: '',
  branchInstructions: '',
  checks: []
})

const workItem = (id: string, projectId: string, name: string, description = ''): WorkItem => ({
  id,
  projectId,
  name,
  description,
  assistanceMode: false,
  ordering: 0,
  timeline: [
    {
      id: '00000000-0000-4000-8000-000000000002',
      timestamp: '2026-01-01T00:00:00.000Z',
      type: 'work_item_created',
      description: 'Created'
    }
  ],
  promotion: null,
  manualPlanningResult: null,
  workspace: null,
  implementationRuns: [],
  reviewRuns: [],
  lifecycleState: 'draft'
})

const idea = (id: string, title: string): Idea => ({
  id,
  title,
  objective: 'Explore idea',
  projectId: null,
  archived: false,
  conversationIds: ['00000000-0000-4000-8000-000000000001'],
  findings: [],
  questions: [],
  revisions: [],
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z'
})

const conversation = (id: string, title: string): ConversationSummary => ({
  id,
  projectId: 'p1',
  title,
  titleIsCustom: false,
  status: 'idle',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  target: null,
  workItemId: null,
  purpose: 'general',
  latestMessageId: null,
  pendingPermission: false,
  failed: false
})

const noop = (): void => undefined

test('buildRecordSearchResults matches names and conversation titles immediately and merges message snippets', () => {
  const projects = [project('p1', 'Main project', 'Contains dark mode theme')]
  const workItems = [workItem('w1', 'p1', 'Add dark mode')]
  const conversations = [
    conversation('c1', 'Dark mode notes'),
    { ...conversation('c2', 'Unrelated title'), archivedAt: '2026-01-02T00:00:00.000Z' }
  ]

  // While message search is pending (empty matches map), conversation title still matches immediately
  const immediate = buildRecordSearchResults({
    query: 'dark mode',
    scope: 'All',
    fuzzy: true,
    projects,
    workItems,
    ideas: [],
    conversations,
    recentItems: [],
    conversationMatches: new Map(),
    onOpenProject: noop,
    onOpenWorkItem: noop,
    onOpenIdea: noop,
    onOpenConversation: noop
  })
  assert.deepEqual(
    immediate.results.map(({ iconKind, id }) => [iconKind, id]),
    [
      ['Project', 'p1'],
      ['Work Item', 'w1'],
      ['Conversation', 'c1']
    ]
  )

  // Once message matches arrive, c2 appears with snippet and c1 keeps its title match without snippet
  const withMessages = buildRecordSearchResults({
    query: 'dark mode',
    scope: 'All',
    fuzzy: true,
    projects,
    workItems,
    ideas: [],
    conversations,
    recentItems: [],
    conversationMatches: new Map([
      ['c1', { snippet: [{ text: 'dark mode', highlighted: true }] }],
      ['c2', { snippet: [{ text: 'dark mode', highlighted: true }], earlierAttempt: true }]
    ]),
    onOpenProject: noop,
    onOpenWorkItem: noop,
    onOpenIdea: noop,
    onOpenConversation: noop
  })
  assert.deepEqual(
    withMessages.results.map(({ iconKind, id, snippet, badge }) => [
      iconKind,
      id,
      Boolean(snippet),
      badge ?? null
    ]),
    [
      ['Project', 'p1', true, null],
      ['Work Item', 'w1', false, null],
      ['Conversation', 'c1', false, null],
      ['Conversation', 'c2', true, 'Earlier attempt']
    ]
  )
  assert.equal(withMessages.results.find((result) => result.id === 'c2')?.archived, true)
})

test('fuzzy matching finds skipped letters when on and requires contiguous text when off', () => {
  const base = {
    scope: 'All' as const,
    projects: [],
    workItems: [workItem('w1', 'p1', 'Add dark mode')],
    ideas: [],
    conversations: [],
    recentItems: [],
    conversationMatches: new Map(),
    onOpenProject: noop,
    onOpenWorkItem: noop,
    onOpenIdea: noop,
    onOpenConversation: noop
  }
  assert.equal(
    buildRecordSearchResults({ ...base, query: 'drk md', fuzzy: true }).results.length,
    1
  )
  assert.equal(
    buildRecordSearchResults({ ...base, query: 'drk md', fuzzy: false }).results.length,
    0
  )
  assert.equal(
    buildRecordSearchResults({ ...base, query: 'DARK MODE', fuzzy: false }).results.length,
    1
  )
})

test('empty query shows recent Projects, Work Items, Ideas and Conversations newest first, filtered and excluding deleted records', () => {
  const opened: string[] = []
  const base = {
    query: '   ',
    fuzzy: true,
    projects: [project('p1', 'Alpha')],
    workItems: [workItem('w1', 'p1', 'Fix login')],
    ideas: [idea('i1', 'Keyboard shortcuts')],
    conversations: [conversation('c1', 'Release chat')],
    recentItems: [
      { kind: 'Idea' as const, id: 'i1' },
      { kind: 'Work Item' as const, id: 'deleted-work-item' },
      { kind: 'Conversation' as const, id: 'c1' },
      { kind: 'Work Item' as const, id: 'w1' },
      { kind: 'Project' as const, id: 'p1' }
    ],
    conversationMatches: new Map(),
    onOpenProject: (item: Project, permanent?: boolean) => opened.push(`P:${item.id}:${permanent}`),
    onOpenWorkItem: (item: WorkItem, permanent?: boolean) =>
      opened.push(`W:${item.id}:${permanent}`),
    onOpenIdea: (item: Idea, permanent?: boolean) => opened.push(`I:${item.id}:${permanent}`),
    onOpenConversation: (item: ConversationSummary, permanent?: boolean) =>
      opened.push(`C:${item.id}:${permanent}`)
  }

  const all = buildRecordSearchResults({ ...base, scope: 'All' })
  assert.equal(all.sectionLabel, 'Recent')
  assert.deepEqual(
    all.results.map(({ iconKind, id }) => [iconKind, id]),
    [
      ['Idea', 'i1'],
      ['Conversation', 'c1'],
      ['Work Item', 'w1'],
      ['Project', 'p1']
    ]
  )
  all.results[0].open(true)
  assert.deepEqual(opened, ['I:i1:true'])

  const workItemsOnly = buildRecordSearchResults({ ...base, scope: 'Work Item' })
  assert.deepEqual(
    workItemsOnly.results.map(({ iconKind, id }) => [iconKind, id]),
    [['Work Item', 'w1']]
  )
})

test('selection defaults to first item, sticks to the same record across updates, and moves with arrows', () => {
  const initial = [{ key: 'Project:p1' }, { key: 'Work Item:w1' }]
  assert.equal(resolveSelectedKey(initial, null), 'Project:p1')
  assert.equal(resolveSelectedKey([], null), null)

  // More results arrive above and below the selected Work Item
  const expanded = [
    { key: 'Project:p0' },
    { key: 'Project:p1' },
    { key: 'Work Item:w1' },
    { key: 'Conversation:c1' }
  ]
  assert.equal(resolveSelectedKey(expanded, 'Work Item:w1'), 'Work Item:w1')

  // Selected record no longer matches -> selects first result
  const changed = [{ key: 'Work Item:w2' }, { key: 'Conversation:c2' }]
  assert.equal(resolveSelectedKey(changed, 'Work Item:w1'), 'Work Item:w2')

  assert.equal(stepSelectedKey(expanded, 'Project:p0', -1), 'Project:p0')
  assert.equal(stepSelectedKey(expanded, 'Project:p0', 1), 'Project:p1')
  assert.equal(stepSelectedKey(expanded, 'Conversation:c1', 1), 'Conversation:c1')
  assert.equal(stepSelectedKey(expanded, 'Conversation:c1', -1), 'Work Item:w1')
})

test('openSearch opens the registered mode handler and recordSearchMode provides hint and empty text', () => {
  const calls: string[] = []
  const unregister = registerSearchOpener((mode) => calls.push(mode))
  openSearch()
  openSearch('records')
  unregister()
  openSearch('records')
  assert.deepEqual(calls, ['records', 'records'])
  assert.equal(recordSearchMode.emptyText, 'No results')
  assert.ok(recordSearchMode.hint.length >= 4)
})
