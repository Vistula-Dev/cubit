import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  defaultAnswerShortcuts,
  findNextUnansweredQuestionId,
  hasConcurrentAnswerConflict,
  hasQuestionAnswerDraft,
  matchesAnswerShortcut,
  questionAnswerDraftKey
} from '../../src/renderer/src/components/ideas/answerEditorModel.ts'
import { isSuggestedAnswerDismissed } from '../../src/shared/ideas/ideas.ts'

describe('answerEditorModel', () => {
  it('builds distinct draft keys per idea and question', () => {
    const first = questionAnswerDraftKey('idea-1', 'q-1')
    const second = questionAnswerDraftKey('idea-1', 'q-2')
    const other = questionAnswerDraftKey('idea-2', 'q-1')
    assert.notEqual(first, second)
    assert.notEqual(first, other)
  })

  it('detects unfinished drafts and ignores blank or unchanged text', () => {
    assert.equal(hasQuestionAnswerDraft({ text: '' }, null), false)
    assert.equal(hasQuestionAnswerDraft({ text: '   ' }, null), false)
    assert.equal(hasQuestionAnswerDraft({ text: 'Half-written answer' }, null), true)
    assert.equal(hasQuestionAnswerDraft({ text: 'JSON' }, 'JSON'), false)
    assert.equal(hasQuestionAnswerDraft({ text: 'JSON with schema' }, 'JSON'), true)
  })

  it('detects concurrent answers written in another window', () => {
    assert.equal(hasConcurrentAnswerConflict({ text: 'My draft', baseAnswer: null }, null), false)
    assert.equal(
      hasConcurrentAnswerConflict({ text: 'My draft', baseAnswer: null }, 'Answered elsewhere'),
      true
    )
    assert.equal(
      hasConcurrentAnswerConflict({ text: 'Revised draft', baseAnswer: 'First' }, 'First'),
      false
    )
    assert.equal(
      hasConcurrentAnswerConflict({ text: 'Revised draft', baseAnswer: 'First' }, 'Second'),
      true
    )
    assert.equal(hasConcurrentAnswerConflict({ text: '', baseAnswer: null }, 'Elsewhere'), false)
  })

  it('finds the next unanswered question and wraps around when needed', () => {
    const questions = [
      { id: 'q1', answer: null },
      { id: 'q2', answer: 'Done' },
      { id: 'q3', answer: null },
      { id: 'q4', answer: null }
    ]
    assert.equal(findNextUnansweredQuestionId(questions, 'q1'), 'q3')
    assert.equal(findNextUnansweredQuestionId(questions, 'q3'), 'q4')
    assert.equal(findNextUnansweredQuestionId(questions, 'q4'), 'q1')
    assert.equal(findNextUnansweredQuestionId([{ id: 'q1', answer: null }], 'q1'), null)
  })

  it('matches default Ctrl+Enter, macOS Cmd+Enter, Escape, and changed shortcuts', () => {
    const event = (
      overrides: Partial<Parameters<typeof matchesAnswerShortcut>[0]>
    ): Parameters<typeof matchesAnswerShortcut>[0] => ({
      key: 'Enter',
      ctrlKey: false,
      metaKey: false,
      altKey: false,
      shiftKey: false,
      isComposing: false,
      ...overrides
    })

    // Default save shortcut: Ctrl+Enter on Windows/Linux, Cmd+Enter on macOS.
    assert.equal(
      matchesAnswerShortcut(event({ ctrlKey: true }), defaultAnswerShortcuts.save, false),
      true
    )
    assert.equal(
      matchesAnswerShortcut(event({ metaKey: true }), defaultAnswerShortcuts.save, false),
      false
    )
    assert.equal(
      matchesAnswerShortcut(event({ metaKey: true }), defaultAnswerShortcuts.save, true),
      true
    )
    assert.equal(
      matchesAnswerShortcut(event({ ctrlKey: true }), defaultAnswerShortcuts.save, true),
      false
    )
    assert.equal(
      matchesAnswerShortcut(
        event({ ctrlKey: true, isComposing: true }),
        defaultAnswerShortcuts.save,
        false
      ),
      false
    )

    // Default leave shortcut: Escape.
    assert.equal(
      matchesAnswerShortcut(event({ key: 'Escape' }), defaultAnswerShortcuts.leave, false),
      true
    )
    assert.equal(
      matchesAnswerShortcut(
        event({ key: 'Escape', shiftKey: true }),
        defaultAnswerShortcuts.leave,
        false
      ),
      false
    )

    // Changed shortcuts are respected.
    assert.equal(matchesAnswerShortcut(event({ key: 's', ctrlKey: true }), 'Ctrl+S', false), true)
    assert.equal(
      matchesAnswerShortcut(event({ key: 'Enter', altKey: true }), 'Alt+Enter', false),
      true
    )
  })

  it('suppresses dismissed suggested answers until new evidence appears', () => {
    const sourceA = {
      conversationId: '00000000-0000-4000-8000-000000000001',
      turnId: '00000000-0000-4000-8000-000000000002',
      messageId: '00000000-0000-4000-8000-000000000003'
    }
    const sourceB = {
      conversationId: '00000000-0000-4000-8000-000000000001',
      turnId: '00000000-0000-4000-8000-000000000004',
      messageId: '00000000-0000-4000-8000-000000000005'
    }
    const idea = {
      dismissedAnswers: [{ questionId: 'q1', sources: [sourceA] }]
    }
    assert.equal(isSuggestedAnswerDismissed(idea, { questionId: 'q1', sources: [sourceA] }), true)
    assert.equal(
      isSuggestedAnswerDismissed(idea, { questionId: 'q1', sources: [sourceA, sourceB] }),
      false
    )
    assert.equal(isSuggestedAnswerDismissed(idea, { questionId: 'q2', sources: [sourceA] }), false)
  })
})
