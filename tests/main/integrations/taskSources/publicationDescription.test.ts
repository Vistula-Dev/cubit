import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import test from 'node:test'
import { publicationContent } from '../../../../src/main/integrations/taskSources/publicationDescription.ts'
import type { ExecutionInput } from '../../../../src/shared/ideas/executionInput.ts'
import { emptySkillMethod } from '../../../../src/shared/skillMethods.ts'

test('publishes generated ticket criteria and exclusions once, retaining edited scope and decisions', async () => {
  const input: ExecutionInput = {
    id: randomUUID(),
    ideaId: randomUUID(),
    specificationRevisionId: randomUUID(),
    breakdownRevisionId: randomUUID(),
    ticket: {
      id: randomUUID(),
      title: 'First slice',
      objective: 'Deliver the first behavior',
      exclusions: 'No second feature',
      acceptanceCriteria: ['It works', 'It handles missing input'],
      requirementIds: [randomUUID()],
      decisionIds: [],
      blockers: []
    },
    problem: 'Need a capability',
    intendedBehavior: 'Deliver it',
    constraints: '',
    nonGoals: '',
    requirements: [],
    decisions: [{ id: randomUUID(), text: 'Keep the existing component library.', sources: [] }],
    methods: {
      planning: emptySkillMethod('planning'),
      implementation: emptySkillMethod('implementation')
    },
    blockerWorkItemIds: [],
    createdAt: new Date().toISOString()
  }
  const generated =
    '<p>Deliver the first behavior<br><br>Acceptance criteria:<br>- It works<br>- It handles missing input<br><br>Exclusions:<br>No second feature</p>'
  for (const description of [
    generated,
    generated.replace('</p>', '<br>Additional reviewed detail.</p>')
  ]) {
    const published = await publicationContent({ description, executionInput: input })
    assert.ok(published.includes(input.ticket.objective))
    for (const value of [
      ...input.ticket.acceptanceCriteria,
      input.ticket.exclusions,
      'Acceptance criteria',
      'Exclusions',
      input.decisions[0].text
    ])
      assert.equal(published.split(value).length, 2, value)
    if (description !== generated) assert.ok(published.includes('Additional reviewed detail.'))
    assert.ok(!published.includes('<br>'))
  }
})

test('publishes a local Work Item description without adding empty ticket sections', async () => {
  const published = await publicationContent({ description: 'Local scope only.' })
  assert.ok(published.includes('Local scope only.'))
  assert.ok(!published.includes('## Exclusions'))
  assert.ok(!published.includes('## Acceptance criteria'))
})
