import { generateProjectDefaults } from '../src/main/ideas/generateProjectDefaults.ts'
import * as generation from '../src/main/ideas/generateIdeaContent.ts'
import * as evidence from '../src/main/ideas/specificationEvidence.ts'
import type { IdeaGenerationInput } from '../src/main/ideas/generateIdeaContent.ts'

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
    ]
  } as unknown as IdeaGenerationInput
}

test('uses reviewed current specification and human messages for a compact request', async () => {
  const request = jest
    .spyOn(generation, 'runIdeaPrompt')
    .mockResolvedValue({ name: 'Roster', description: 'Desktop application' })
  const extract = jest.spyOn(evidence, 'extractSpecificationEvidence')
  await expect(generateProjectDefaults(input(true))).resolves.toEqual({
    name: 'Roster',
    description: 'Desktop application'
  })
  expect(request).toHaveBeenCalledTimes(1)
  expect(request.mock.calls[0][2]).toContain('Use Electron')
  expect(request.mock.calls[0][2]).not.toContain('x'.repeat(1000))
  expect(extract).not.toHaveBeenCalled()
})

test.each([
  [false, false],
  [true, true]
])(
  'uses bounded discussion evidence when no current reviewed specification exists',
  async (reviewed, recent) => {
    const extract = jest
      .spyOn(evidence, 'extractSpecificationEvidence')
      .mockResolvedValue({
        entries: [{ text: 'Electron', status: 'accepted', sources: ['S1'] }],
        sources: []
      })
    const request = jest
      .spyOn(generation, 'runIdeaPrompt')
      .mockResolvedValue({ name: 'Roster', description: 'Desktop application' })
    await generateProjectDefaults(input(reviewed, recent))
    expect(extract).toHaveBeenCalledTimes(1)
    expect(request.mock.calls[0][2]).toContain('Electron')
    expect(request.mock.calls[0][2]).not.toContain('x'.repeat(1000))
  }
)
