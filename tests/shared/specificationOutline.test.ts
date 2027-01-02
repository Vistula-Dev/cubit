import { strict as assert } from 'node:assert'
import test from 'node:test'
import type { Idea } from '../../src/shared/ideas/ideas.ts'
import { outlineDraft, specificationOutline } from '../../src/shared/ideas/specificationOutline.ts'

type Finding = Idea['findings'][number]

const source = (id: string): Finding['sources'][number] => ({
  conversationId: 'chat',
  turnId: 'turn',
  messageId: id
})

function finding(
  id: string,
  text: string,
  status: Finding['status'] = 'adopted',
  sources = [source(`message-${id}`)]
): Finding {
  return { id, text, status, sources }
}

function idea(objective: string, findings: Finding[] = []): Pick<Idea, 'objective' | 'findings'> {
  return { objective, findings }
}

test('every adopted decision becomes a requirement that links to it and its messages', () => {
  const outline = specificationOutline(
    idea('Open the app faster', [
      finding('a', 'Decision: Use Ctrl+K'),
      finding('b', 'Show recent files first'),
      finding('c', 'Preload everything', 'rejected'),
      finding('d', 'Maybe add themes', 'proposed')
    ])
  )
  assert.equal(outline.problem, 'Open the app faster')
  assert.deepEqual(outline.requirements, [
    { text: 'Use Ctrl+K', decisionId: 'a', sources: [source('message-a')] },
    { text: 'Show recent files first', decisionId: 'b', sources: [source('message-b')] }
  ])
  assert.deepEqual(outline.awaiting, [])
})

test('constraints and non-goals go to their sections with their evidence', () => {
  const shared = source('shared')
  const outline = specificationOutline(
    idea('Sync notes\n\n## Out of scope\nSharing\n\nConstraints: Work offline', [
      finding('a', 'Constraint: Keep data local', 'adopted', [shared]),
      finding('b', '**Non-goal:** Cloud accounts', 'adopted', [shared, source('two')])
    ])
  )
  assert.equal(outline.problem, 'Sync notes')
  assert.equal(outline.constraints, 'Work offline\n\nKeep data local')
  assert.equal(outline.nonGoals, 'Sharing\n\nCloud accounts')
  assert.deepEqual(outline.requirements, [])
  assert.deepEqual(outline.sources, [shared, source('two')])
})

test('a labelled line ends at the next blank line', () => {
  const outline = specificationOutline(
    idea('Sync notes\nConstraint: Work offline\nand on trains\n\nAlso search them')
  )
  assert.equal(outline.problem, 'Sync notes\n\nAlso search them')
  assert.equal(outline.constraints, 'Work offline\nand on trains')
})

test('text that fits no section awaits organization with its source', () => {
  const outline = specificationOutline(
    idea('Sync notes\n\n## Competitors\nTwo apps do this', [
      finding('a', 'Use JSON\n\n### Open risks\nFiles may grow')
    ])
  )
  assert.equal(outline.problem, 'Sync notes')
  assert.deepEqual(outline.requirements, [
    { text: 'Use JSON', decisionId: 'a', sources: [source('message-a')] }
  ])
  assert.deepEqual(outline.awaiting, [
    { text: 'Competitors\nTwo apps do this', sources: [] },
    { text: 'Open risks\nFiles may grow', sources: [source('message-a')] }
  ])
})

test('requirements written in the objective are not agreed', () => {
  const outline = specificationOutline(idea('Sync notes\n\nRequirements:\n- Merge conflicts'))
  assert.deepEqual(outline.requirements, [])
  assert.deepEqual(outline.awaiting, [{ text: 'Requirements\n- Merge conflicts', sources: [] }])
})

test('an objective under its own title still states the problem', () => {
  const outline = specificationOutline(idea('# Offline notes\nNotes get lost'))
  assert.equal(outline.problem, 'Offline notes\nNotes get lost')
  assert.deepEqual(outline.awaiting, [])
})

test('code is not read as headings', () => {
  const text = 'Run this\n\n```sh\n# Constraints\nmake\n```'
  assert.equal(specificationOutline(idea(text)).problem, text)
})

test('without decisions the outline holds only the objective', () => {
  const outline = specificationOutline(idea('Open the app faster'))
  assert.deepEqual(outline, {
    problem: 'Open the app faster',
    intendedBehavior: '',
    constraints: '',
    nonGoals: '',
    requirements: [],
    sources: [],
    awaiting: []
  })
  assert.deepEqual(outlineDraft(outline, [], []).requirements, [])
})

test('the draft gives each requirement one empty criterion and leaves out what awaits', () => {
  const outline = specificationOutline(
    idea('Sync notes\n\n## Competitors\nTwo apps do this', [finding('a', 'Use JSON')])
  )
  assert.deepEqual(outlineDraft(outline, [{ id: 'r', number: 3 }], [{ id: 'c', number: 7 }]), {
    problem: 'Sync notes',
    intendedBehavior: '',
    constraints: '',
    nonGoals: '',
    decisionIds: [],
    sources: [],
    requirements: [
      {
        id: 'r',
        number: 3,
        text: 'Use JSON',
        acceptanceCriteria: [{ id: 'c', number: 7, text: '', sources: [] }],
        sources: [source('message-a')],
        decisionIds: ['a'],
        questionIds: []
      }
    ]
  })
})

test('headings below a known section stay in it', () => {
  const outline = specificationOutline(
    idea('Sync notes\n\n## Key constraints\n### Privacy\nNo cloud\n\n## Competitors\nTwo apps')
  )
  assert.equal(outline.constraints, '### Privacy\nNo cloud')
  assert.deepEqual(outline.awaiting, [{ text: 'Competitors\nTwo apps', sources: [] }])
})

test('a decision under its own title is a requirement', () => {
  const outline = specificationOutline(
    idea('Sync notes', [
      finding('a', '## Storage\nUse SQLite'),
      finding('b', '### Decision 2: Keep one file')
    ])
  )
  assert.deepEqual(
    outline.requirements.map(({ text }) => text),
    ['Storage\nUse SQLite', 'Keep one file']
  )
  assert.deepEqual(outline.awaiting, [])
})
