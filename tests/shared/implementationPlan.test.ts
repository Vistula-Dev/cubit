import { strict as assert } from 'node:assert'
import test from 'node:test'
import {
  implementationPlanMaxLength,
  implementationPlanSchema,
  implementationPlanSections
} from '../../src/shared/workItems/implementationPlan.ts'

test('stores an Implementation Plan as bounded free Markdown', () => {
  assert.equal(
    implementationPlanSchema.safeParse('# Scope\n\nImplement the requested feature.').success,
    true
  )
  assert.equal(
    implementationPlanSchema.safeParse('Free Markdown without enforced headings.').success,
    true
  )
  assert.equal(implementationPlanSchema.safeParse('   ').success, false)
  assert.equal(implementationPlanSchema.safeParse({ scope: 'Not free Markdown.' }).success, false)
  assert.equal(
    implementationPlanSchema.safeParse('x'.repeat(implementationPlanMaxLength + 1)).success,
    false
  )
})

test('defines the sections supplied to the Implementation Plan agent', () => {
  assert.deepEqual(implementationPlanSections, [
    'Scope',
    'Relevant code',
    'Implementation steps',
    'Validation strategy',
    'Risks',
    'Unresolved questions',
    'Limitations',
    'Assumptions'
  ])
})
