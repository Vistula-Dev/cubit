import assert from 'node:assert/strict'
import test from 'node:test'
import {
  sameWorkbenchTabContent,
  type WorkbenchTabContentProps
} from '../../src/renderer/src/app/sameWorkbenchTabContent.ts'

function fixture(kind: 'idea' | 'ideas'): WorkbenchTabContentProps {
  return {
    tab: { content: { kind, entityId: kind === 'idea' ? 'idea-1' : 'all' } },
    inner: false,
    onIdeaSections: () => {},
    workbench: {
      ideas: {
        ideas: [
          { id: 'idea-1', title: 'First' },
          { id: 'idea-2', title: 'Other' }
        ],
        error: null,
        request: () => {}
      },
      projects: { projects: [], workItems: [] },
      conversations: { conversations: [{ id: 'conversation-1' }] }
    }
  } as unknown as WorkbenchTabContentProps
}

for (const kind of ['idea', 'ideas'] as const) {
  test(`${kind} tab ignores Conversation changes but responds to its inputs`, () => {
    const before = fixture(kind)
    const unrelated = {
      ...before,
      workbench: {
        ...before.workbench,
        conversations: { ...before.workbench.conversations, conversations: [] }
      }
    }
    assert.equal(sameWorkbenchTabContent(before, unrelated), true)
    const withError = {
      ...unrelated,
      workbench: {
        ...unrelated.workbench,
        ideas: { ...unrelated.workbench.ideas, error: 'Could not save' }
      }
    }
    assert.equal(sameWorkbenchTabContent(before, withError), false)
    const withProjects = {
      ...unrelated,
      workbench: {
        ...unrelated.workbench,
        projects: { ...unrelated.workbench.projects, projects: [] }
      }
    }
    assert.equal(sameWorkbenchTabContent(before, withProjects), false)
    const items = before.workbench.ideas.ideas
    const changed = {
      ...unrelated,
      workbench: {
        ...unrelated.workbench,
        ideas: {
          ...unrelated.workbench.ideas,
          ideas: [{ ...items[0], title: 'Updated' }, items[1]]
        }
      }
    }
    // This is the latest input received on activation after a period of inactivity.
    assert.equal(sameWorkbenchTabContent(before, changed), false)
  })
}

test('an Idea tab ignores another Idea but catches up on Work Item changes', () => {
  const before = fixture('idea')
  const items = before.workbench.ideas.ideas
  const otherIdea = {
    ...before,
    workbench: {
      ...before.workbench,
      ideas: { ...before.workbench.ideas, ideas: [items[0], { ...items[1], title: 'Updated' }] }
    }
  }
  assert.equal(sameWorkbenchTabContent(before, otherIdea), true)
  const changedItems = {
    ...otherIdea,
    workbench: {
      ...otherIdea.workbench,
      projects: { ...otherIdea.workbench.projects, workItems: [] }
    }
  }
  assert.equal(sameWorkbenchTabContent(before, changedItems), false)
})
