import type { Idea, IdeaSource, SpecificationContent } from '../../../../shared/ideas/ideas'

export function sourceKey(source: IdeaSource): string {
  return `${source.conversationId}/${source.turnId}/${source.messageId}`
}

export function readSources(data: FormData, name: string): IdeaSource[] {
  return String(data.get(name) ?? '')
    .split(',')
    .filter(Boolean)
    .map((key) => {
      const [conversationId, turnId, messageId] = key.split('/')
      return { conversationId, turnId, messageId }
    })
}

export function readSpecification(form: HTMLFormElement, idea: Idea): SpecificationContent {
  const data = new FormData(form)
  return {
    problem: String(data.get('problem')),
    intendedBehavior: String(data.get('intendedBehavior')),
    constraints: String(data.get('constraints')),
    nonGoals: String(data.get('nonGoals')),
    sources: readSources(data, 'sources'),
    decisionIds: idea.findings
      .filter((finding) => finding.status === 'adopted')
      .map((finding) => finding.id),
    requirements: String(data.get('requirementIds'))
      .split(',')
      .map((id) => ({
        id,
        text: String(data.get(`${id}:text`)),
        acceptanceCriteria: String(data.get(`${id}:criteria`))
          .split('\n')
          .map((text) => text.trim())
          .filter(Boolean),
        sources: readSources(data, `${id}:sources`)
      }))
  }
}
