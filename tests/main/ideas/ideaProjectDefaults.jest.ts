import { generateProjectDefaults } from '../../../src/main/ideas/generateProjectDefaults.ts'
import * as generation from '../../../src/main/ideas/generateIdeaContent.ts'
import * as evidence from '../../../src/main/ideas/specificationEvidence.ts'
import type { IdeaGenerationInput } from '../../../src/main/ideas/generateIdeaContent.ts'

afterEach(() => jest.restoreAllMocks())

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
  const request = jest
    .spyOn(generation, 'runIdeaPrompt')
    .mockResolvedValue({ name: 'Roster', description: 'Desktop application' })
  const extract = jest.spyOn(evidence, 'extractSpecificationEvidence')
  await expect(generateProjectDefaults(input(true))).resolves.toEqual({
    name: 'Roster',
    description: 'Desktop application'
  })
  expect(request).toHaveBeenCalledTimes(1)
  expect(request.mock.calls[0][2].prompt).toContain('Electron')
  expect(request.mock.calls[0][2].prompt).not.toContain('Use Electron')
  expect(request.mock.calls[0][2].prompt).not.toContain('x'.repeat(1000))
  expect(extract).not.toHaveBeenCalled()
})

test('uses bounded discussion evidence when no reviewed specification exists', async () => {
  const extract = jest.spyOn(evidence, 'extractSpecificationEvidence').mockResolvedValue({
    entries: [{ text: 'Electron', status: 'accepted', sources: ['S1'] }],
    sources: []
  })
  const request = jest
    .spyOn(generation, 'runIdeaPrompt')
    .mockResolvedValue({ name: 'Roster', description: 'Desktop application' })
  await generateProjectDefaults(input(false))
  expect(extract).toHaveBeenCalledTimes(1)
  expect(request.mock.calls[0][2].prompt).toContain('Electron')
  expect(request.mock.calls[0][2].prompt).not.toContain('x'.repeat(1000))
})

test('keeps the reviewed specification and uses only later messages as corrections', async () => {
  const request = jest
    .spyOn(generation, 'runIdeaPrompt')
    .mockResolvedValue({ name: 'Roster', description: 'Desktop application' })
  const extract = jest.spyOn(evidence, 'extractSpecificationEvidence')
  await generateProjectDefaults(input(true, true))
  const prompt = request.mock.calls[0][2].prompt
  expect(prompt).toContain('"specification"')
  expect(prompt).toContain('Use Electron')
  expect(prompt).not.toContain('x'.repeat(1000))
  expect(extract).not.toHaveBeenCalled()
})

test('fits final Project defaults synthesis to the request budget', async () => {
  const data = input(false)
  const budget = evidence.specificationBudget(data)
  jest.spyOn(evidence, 'extractSpecificationEvidence').mockResolvedValue({
    entries: Array.from({ length: 80 }, (_, index) => ({
      text: `Decision ${index}: ${'d'.repeat(400)}`,
      status: 'accepted',
      sources: ['S1']
    })),
    sources: []
  })
  const request = jest
    .spyOn(generation, 'runIdeaPrompt')
    .mockResolvedValue({ name: 'Roster', description: 'Desktop application' })
  await generateProjectDefaults(data)
  expect(request.mock.calls[0][2].prompt).toContain('Decision ')
  expect(Buffer.byteLength(request.mock.calls[0][2].prompt)).toBeLessThanOrEqual(budget)
})

test('keeps the reviewed specification when the provider rejects the initial request size', async () => {
  const request = jest
    .spyOn(generation, 'runIdeaPrompt')
    .mockRejectedValueOnce(new Error('context_length_exceeded'))
    .mockResolvedValueOnce({ name: 'Roster', description: 'Desktop application' })
  const extract = jest.spyOn(evidence, 'extractSpecificationEvidence')
  await generateProjectDefaults(input(true, true))
  expect(request).toHaveBeenCalledTimes(2)
  expect(request.mock.calls[1][2].prompt).toContain('"specification"')
  expect(request.mock.calls[1][2].prompt).toContain('Use Electron')
  expect(extract).not.toHaveBeenCalled()
})
