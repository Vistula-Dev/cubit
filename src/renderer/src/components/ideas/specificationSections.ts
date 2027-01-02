import type { IdeaRequirement } from '../../../../shared/ideas/ideaEvidence'
import type {
  Idea,
  SpecificationContent,
  SpecificationRevision
} from '../../../../shared/ideas/ideas'
import type { SpecificationPart } from './SpecificationNavigation'

/** One section of the document, which the outline lists under the same title. */
export interface SpecificationSection {
  part: SpecificationPart
  title: string
  markdown: string
  requirements?: IdeaRequirement[]
}

/** The sections of a Specification in reading order, without the empty optional ones. */
export function specificationSections(
  content: SpecificationContent,
  questions: Idea['questions'],
  decisions: SpecificationRevision['decisions']
): SpecificationSection[] {
  const sections: SpecificationSection[] = [
    { part: 'problem', title: 'Problem', markdown: content.problem },
    {
      part: 'intendedBehavior',
      title: 'Intended behavior',
      markdown: content.intendedBehavior
    },
    {
      part: 'requirements',
      title: 'Requirements',
      markdown: '',
      requirements: content.requirements
    }
  ]
  if (content.constraints)
    sections.push({ part: 'constraints', title: 'Constraints', markdown: content.constraints })
  if (content.nonGoals)
    sections.push({ part: 'nonGoals', title: 'Non-goals', markdown: content.nonGoals })
  if (decisions.length)
    sections.push({
      part: 'decisions',
      title: 'Agreed decisions',
      markdown: decisions.map((decision) => `- ${decision.text}`).join('\n\n')
    })
  if (questions.length)
    sections.push({
      part: 'questions',
      title: 'Questions',
      markdown: questions
        .map(
          (question) =>
            `- ${question.text}: ${question.answer ?? (question.blocking ? 'Unresolved — blocks review' : 'Unresolved')}`
        )
        .join('\n\n')
    })
  return sections
}
