import { randomUUID } from 'node:crypto'
import type { IdeaSource } from '../../../src/shared/ideas/ideas.ts'

interface EvidenceQuestion {
  id: string
  text: string
  answer: string
}

/** The context that Idea prompts give the model, as far as the fakes read it. */
export interface IdeaEvidence {
  title: string
  objective: string
  messages: Array<{ role: 'user' | 'assistant'; text: string; source: IdeaSource }>
  questions: EvidenceQuestion[]
  currentSpecification?: {
    intendedBehavior: string
    decisionIds: string[]
    requirements: Array<{
      id: string
      number?: number
      acceptanceCriteria?: Array<{ id: string; number?: number }>
    }>
  }
  currentBreakdown?: { tickets: Array<{ id: string }> }
}

interface SpecificationDraft {
  problem: string
  intendedBehavior: string
  requirements: Array<{
    existingId: string | null
    text: string
    acceptanceCriteria: Array<{
      existingId: string | null
      text: string
      sources: IdeaSource[]
    }>
    sources: IdeaSource[]
  }>
  constraints: string
  nonGoals: string
  sources: IdeaSource[]
}

export const projectDefaults = {
  name: 'Action Tracker',
  description: 'A TypeScript desktop application for tracking actions.'
}

/** Reads the evidence when the prompt asks for this task. */
export function evidenceFor(task: string, prompt: string): IdeaEvidence | null {
  return prompt.startsWith(task) ? JSON.parse(prompt.split('\nContext:\n')[1]) : null
}

export function latestUserMessage(evidence: IdeaEvidence): IdeaEvidence['messages'][number] {
  return evidence.messages.findLast((message) => message.role === 'user')!
}

/** A specification that restates the last user message as its only requirement. */
export function draftSpecification(evidence: IdeaEvidence): SpecificationDraft {
  const latest = latestUserMessage(evidence)
  const existingRequirement = evidence.currentSpecification?.requirements[0]
  return {
    problem: evidence.objective,
    intendedBehavior: latest.text,
    requirements: [
      {
        existingId: existingRequirement?.id ?? null,
        text: latest.text,
        acceptanceCriteria: [
          {
            existingId: existingRequirement?.acceptanceCriteria?.[0]?.id ?? null,
            text: `Verify: ${latest.text}`,
            sources: [latest.source]
          }
        ],
        sources: [latest.source]
      }
    ],
    constraints: evidence.questions
      .filter((question) => !question.answer)
      .map((question) => question.text)
      .join('\n'),
    nonGoals: '',
    sources: [latest.source]
  }
}

/** One ticket that delivers every requirement, optionally blocked by itself. */
export function draftBreakdown(
  evidence: IdeaEvidence,
  ticket: { title: string; objective: string; criterion: string; blocksItself?: boolean }
): object {
  const specification = evidence.currentSpecification!
  const id = evidence.currentBreakdown?.tickets[0]?.id ?? randomUUID()
  return {
    tickets: [
      {
        id,
        title: ticket.title,
        objective: ticket.objective,
        exclusions: 'No automatic execution',
        acceptanceCriteria: [ticket.criterion],
        requirementIds: specification.requirements.map((requirement) => requirement.id),
        decisionIds: specification.decisionIds,
        blockers: ticket.blocksItself ? [{ ticketId: id, kind: 'code' }] : []
      }
    ],
    deferrals: []
  }
}
