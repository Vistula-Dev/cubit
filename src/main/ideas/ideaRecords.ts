import type { Idea, IdeaSource } from '../../shared/ideas/ideas.ts'

/** One saved fact of an Idea outside its discussion. */
export interface IdeaRecord {
  kind: 'objective' | 'finding' | 'question' | 'currentSpecification'
  id?: string
  text: string
  status?: Idea['findings'][number]['status']
  blocking?: boolean
  answered?: boolean
  /** Labels of the messages that support it. */
  sources?: string[]
}

/** The objective, findings, questions and current specification text of an Idea, each complete. */
export function ideaRecords(idea: Idea, labels: ReadonlyMap<string, string>): IdeaRecord[] {
  const current = idea.revisions.at(-1)?.content
  return [
    { kind: 'objective', text: idea.objective },
    ...(['problem', 'intendedBehavior', 'constraints', 'nonGoals'] as const).flatMap((field) =>
      current?.[field]
        ? [{ kind: 'currentSpecification' as const, id: field, text: current[field] }]
        : []
    ),
    ...idea.findings.map(({ id, text, status, sources }) => ({
      kind: 'finding' as const,
      id,
      text,
      status,
      sources: sources.flatMap((source) => labels.get(sourceKey(source)) ?? [])
    })),
    ...idea.questions.map(({ id, text, blocking, answer }) => ({
      kind: 'question' as const,
      id,
      text: answer === null ? text : `${text}\nAnswer: ${answer}`,
      blocking,
      answered: answer !== null
    }))
  ]
}

export function sourceKey({ conversationId, turnId, messageId }: IdeaSource): string {
  return `${conversationId}/${turnId}/${messageId}`
}

/** The label of each message by its source key, in the order of the sources. */
export function sourceLabels(sources: readonly IdeaSource[]): Map<string, string> {
  return new Map(sources.map((source, index) => [sourceKey(source), `S${index + 1}`]))
}
