import assert from 'node:assert/strict'
import test from 'node:test'
import type { Idea } from '../../src/shared/ideas/ideas.ts'
import {
  sidebarIdeaEntries,
  sidebarIdeaGroups
} from '../../src/renderer/src/components/sidebar/sidebarIdeaGroups.ts'

function idea(id: string, projectId: string | null, updatedAt: string, archived = false): Idea {
  return {
    id,
    projectId,
    updatedAt,
    archived,
    title: id,
    objective: id,
    createdAt: updatedAt,
    conversationIds: [`chat-${id}`],
    findings: [],
    questions: [],
    revisions: []
  }
}

test('Recent Ideas follow discussion activity and edits without including archived Ideas', () => {
  const ideas = [
    idea('personal', null, '2026-10-20'),
    idea('project', 'p', '2026-10-21'),
    idea('archived', null, '2026-10-24', true)
  ]
  const entries = sidebarIdeaEntries(
    ideas,
    [{ id: 'p', name: 'Project' }],
    [{ id: 'chat-personal', updatedAt: '2026-10-23' }]
  )
  assert.deepEqual(
    entries.map(({ idea }) => idea.id),
    ['personal', 'project']
  )
  assert.equal(entries[0].project, undefined)
  assert.equal(entries[1].project?.name, 'Project')
  assert.equal(ideas[0].updatedAt, '2026-10-20')
})

test('project groups keep Personal first, projects alphabetical, and recent ordering within each group', () => {
  const projects = [
    { id: 'z', name: 'Zeta' },
    { id: 'a', name: 'Alpha' }
  ]
  const entries = sidebarIdeaEntries(
    [
      idea('old', 'a', '2026-10-20'),
      idea('recent', 'a', '2026-10-23'),
      idea('other', 'z', '2026-10-22'),
      idea('personal', null, '2026-10-21'),
      idea('orphan', 'missing', '2026-10-24')
    ],
    projects,
    []
  )
  const groups = sidebarIdeaGroups(entries)
  assert.deepEqual(
    groups.map(({ name }) => name),
    ['Personal', 'Alpha', 'Zeta']
  )
  assert.deepEqual(
    groups[0].entries.map(({ idea }) => idea.id),
    ['orphan', 'personal']
  )
  assert.deepEqual(
    groups[1].entries.map(({ idea }) => idea.id),
    ['recent', 'old']
  )
  assert.equal(groups.flatMap(({ entries }) => entries).length, entries.length)
})

test('attaching a Personal Idea moves its derived group without duplicating it', () => {
  const record = idea('move', null, '2026-10-20')
  const projects = [{ id: 'p', name: 'Project' }]
  assert.equal(sidebarIdeaGroups(sidebarIdeaEntries([record], projects, []))[0].name, 'Personal')
  const groups = sidebarIdeaGroups(
    sidebarIdeaEntries([{ ...record, projectId: 'p' }], projects, [])
  )
  assert.equal(groups.length, 1)
  assert.equal(groups[0].name, 'Project')
  assert.equal(groups[0].entries[0].idea.id, 'move')
})
