import { generateProjectDefaults } from '../../../src/main/ideas/generateProjectDefaults.ts'
import { specificationBudget } from '../../../src/main/ideas/specificationEvidence.ts'
import type { IdeaGenerationInput } from '../../../src/main/ideas/generateIdeaContent.ts'
import { startIdeaRuntime } from '../../support/ideaRuntime.ts'

const defaults = { name: 'Roster', description: 'Desktop application' }
const isExtraction = (prompt: string): boolean => prompt.startsWith('Update decision evidence')

function input(reviewed: boolean, recent = false): IdeaGenerationInput {
  return {
    idea: {
      title: 'Roster',
      objective: 'Plan shifts',
      findings: [],
      questions: [],
      revisions: reviewed
        ? [
            {
              createdAt: '2026-01-02T00:00:00.000Z',
              reviewedAt: '2026-01-03T00:00:00.000Z',
              content: {
                problem: 'Problem',
                intendedBehavior: 'Behavior',
                requirements: [{ text: 'Electron' }],
                constraints: '',
                nonGoals: ''
              }
            }
          ]
        : []
    },
    conversations: [
      {
        id: 'conversation',
        turns: [
          {
            id: 'turn',
            status: 'completed',
            messages: [
              {
                id: 'human',
                role: 'user',
                content: 'Use Electron',
                createdAt: recent ? '2026-01-04T00:00:00.000Z' : '2026-01-01T00:00:00.000Z'
              },
              {
                id: 'assistant',
                role: 'assistant',
                content: 'x'.repeat(30_000),
                createdAt: '2026-01-01T00:00:01.000Z'
              }
            ]
          }
        ]
      }
    ],
    // A reported 16k-token context gives a budget below the 30 KB discussion.
    contextTokens: 16_000
  } as unknown as IdeaGenerationInput
}

test('uses the reviewed specification without resending historical messages', async () => {
  const { connect, prompts } = startIdeaRuntime(() => defaults)
  await expect(generateProjectDefaults({ ...input(true), connect })).resolves.toEqual(defaults)
  expect(prompts).toHaveLength(1)
  expect(prompts[0]).toContain('Electron')
  expect(prompts[0]).not.toContain('Use Electron')
  expect(prompts[0]).not.toContain('x'.repeat(1000))
})

test('fits evidence from the discussion to the request budget without a reviewed specification', async () => {
  const { connect, prompts } = startIdeaRuntime((prompt) =>
    isExtraction(prompt)
      ? {
          entries: Array.from({ length: 80 }, (_, index) => ({
            text: `Decision ${index}: ${'d'.repeat(400)}`,
            status: 'accepted',
            sources: ['S1', 'S2']
          })),
          conflicts: []
        }
      : defaults
  )
  const data = { ...input(false), connect }
  await expect(generateProjectDefaults(data)).resolves.toEqual(defaults)
  const final = prompts.at(-1)!
  expect(prompts.slice(0, -1).every(isExtraction)).toBe(true)
  expect(final).toContain('Decision ')
  expect(final).not.toContain('x'.repeat(1000))
  expect(Buffer.byteLength(final)).toBeLessThanOrEqual(specificationBudget(data))
})

test('keeps the reviewed specification and uses only later messages as corrections', async () => {
  const { connect, prompts } = startIdeaRuntime(() => defaults)
  await generateProjectDefaults({ ...input(true, true), connect })
  expect(prompts).toHaveLength(1)
  expect(prompts[0]).toContain('"specification"')
  expect(prompts[0]).toContain('Use Electron')
  expect(prompts[0]).not.toContain('x'.repeat(1000))
})

test('keeps the reviewed specification when the provider rejects the initial request size', async () => {
  const { connect, prompts } = startIdeaRuntime(() => {
    if (prompts.length === 1) throw new Error('context_length_exceeded')
    return defaults
  })
  await generateProjectDefaults({ ...input(true, true), connect })
  expect(prompts).toHaveLength(2)
  expect(prompts.some(isExtraction)).toBe(false)
  expect(prompts[1]).toContain('"specification"')
  expect(prompts[1]).toContain('Use Electron')
})
