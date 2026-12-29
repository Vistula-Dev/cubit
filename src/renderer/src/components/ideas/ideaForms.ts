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

function readIds(data: FormData, name: string): string[] {
  return [
    ...new Set(
      String(data.get(name) ?? '')
        .split(',')
        .filter(Boolean)
    )
  ]
}

function readText(data: FormData, name: string): string {
  return String(data.get(name) ?? '').replace(/\r\n?/g, '\n')
}

export function readSpecification(form: HTMLFormElement, idea: Idea): SpecificationContent {
  const data = new FormData(form)
  return {
    problem: readText(data, 'problem'),
    intendedBehavior: readText(data, 'intendedBehavior'),
    constraints: readText(data, 'constraints'),
    nonGoals: readText(data, 'nonGoals'),
    sources: readSources(data, 'sources'),
    decisionIds: idea.findings
      .filter((finding) => finding.status === 'adopted')
      .map((finding) => finding.id),
    requirements: readIds(data, 'requirementIds').map((id) => ({
      id,
      number: Number(data.get(`${id}:number`)),
      text: readText(data, `${id}:text`),
      acceptanceCriteria: readIds(data, `${id}:criterionIds`).map((criterionId) => ({
        id: criterionId,
        number: Number(data.get(`${criterionId}:number`)),
        text: readText(data, `${criterionId}:text`),
        sources: readSources(data, `${criterionId}:sources`)
      })),
      sources: readSources(data, `${id}:sources`),
      decisionIds: readIds(data, `${id}:decisionIds`),
      questionIds: readIds(data, `${id}:questionIds`)
    }))
  }
}
