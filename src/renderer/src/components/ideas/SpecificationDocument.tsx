import { Group, Stack, Text, UnstyledButton, VisuallyHidden } from '@mantine/core'
import { CaretRightIcon, SidebarSimpleIcon } from '@phosphor-icons/react'
import { memo, useState, type ReactNode } from 'react'
import type { Conversation } from '../../../../shared/conversations'
import {
  ideaSourceKey,
  type IdeaCriterion,
  type IdeaRequirement
} from '../../../../shared/ideas/ideaEvidence'
import type {
  Idea,
  IdeaSource,
  SpecificationContent,
  SpecificationRevision
} from '../../../../shared/ideas/ideas'
import {
  formatCriterionNumber,
  formatRequirementLabel,
  formatRequirementNumber
} from '../../../../shared/ideas/specificationIds'
import { AssistantMarkdown } from '../AssistantMarkdown'
import { IconButton } from '../IconButton'
import { SourceLinks } from './IdeaSources'
import {
  RequirementDetails,
  type RequirementContext,
  type RequirementDetailsProps
} from './RequirementDetails'
import { requirementEvidence, summarizeRequirementLinks } from './requirementLinks'
import type { SpecificationNavigation, SpecificationPart } from './SpecificationNavigation'
import { specificationSections, type SpecificationSection } from './specificationSections'
import { useIsSelected } from './useSelectedRequirement'

/** Connects the document to the panels around it. An accepted snapshot has none. */
export interface SpecificationDocumentLinks {
  navigation: SpecificationNavigation
  context: RequirementContext
  onDetails: (requirementId: string) => void
}

interface SpecificationDocumentProps {
  content?: SpecificationContent
  questions: Idea['questions']
  decisions: SpecificationRevision['decisions']
  conversations: Conversation[]
  onSource: (source: IdeaSource) => void
  links?: SpecificationDocumentLinks
}

function criterionMarkdown(criterion: IdeaCriterion): string {
  const lines = criterion.text.split(/\r\n|\r|\n/)
  const [first, ...rest] = lines
  const code = `**${formatCriterionNumber(criterion.number)}**`
  if (!rest.length) return `- ${code} ${first}`
  return [
    `- ${code} ${first}  `,
    ...rest.map((line, index) => `  ${line}${index < rest.length - 1 ? '  ' : ''}`)
  ].join('\n')
}

function requirementMarkdown(requirement: IdeaRequirement): string {
  return [
    `### ${formatRequirementLabel(requirement)}`,
    requirement.acceptanceCriteria.map(criterionMarkdown).join('\n')
  ].join('\n\n')
}

/** The links of a requirement as text, for a document without expandable details. */
function requirementLinksMarkdown(
  requirement: IdeaRequirement,
  { decisions, questions }: Pick<SpecificationDocumentProps, 'decisions' | 'questions'>
): string {
  const line = (
    label: string,
    ids: string[],
    records: Array<{ id: string; text: string }>
  ): string[] => {
    const texts = ids.flatMap((id) => records.find((record) => record.id === id)?.text ?? [])
    return texts.length ? [`${label}: ${texts.join('; ')}`] : []
  }
  return [
    ...line('Linked decisions', requirement.decisionIds, decisions),
    ...line('Linked questions', requirement.questionIds, questions)
  ].join('\n\n')
}

function DocumentPart({
  part,
  label,
  className = '',
  children
}: {
  part: SpecificationPart
  label: string
  className?: string
  children: ReactNode
}): React.JSX.Element {
  return (
    <section
      aria-label={label}
      data-specification-part={part}
      tabIndex={-1}
      className={`outline-none focus-visible:ring-1 focus-visible:ring-foreground ${className}`}
    >
      {children}
    </section>
  )
}

function ExpandableDetails({
  onDetails,
  ...props
}: RequirementDetailsProps & Pick<SpecificationDocumentLinks, 'onDetails'>): React.JSX.Element {
  const [expanded, setExpanded] = useState(false)
  const code = formatRequirementNumber(props.requirement.number)
  return (
    <div>
      <Group gap="xs" wrap="nowrap">
        <UnstyledButton
          aria-expanded={expanded}
          className="flex items-center gap-1 rounded !text-sm !text-foreground-secondary hover:!text-foreground focus-visible:ring-1 focus-visible:ring-foreground"
          onClick={() => setExpanded(!expanded)}
        >
          <CaretRightIcon aria-hidden size={14} className={expanded ? 'rotate-90' : ''} />
          <VisuallyHidden>{code}</VisuallyHidden>
          {summarizeRequirementLinks(props.requirement, props.context)}
        </UnstyledButton>
        <IconButton
          label={`Show ${code} in the details panel`}
          icon={<SidebarSimpleIcon aria-hidden mirrored size={16} />}
          size="sm"
          onClick={() => onDetails(props.requirement.id)}
        />
      </Group>
      {expanded && (
        <div className="py-2 pl-5">
          <RequirementDetails {...props} />
        </div>
      )}
    </div>
  )
}

const LinkedRequirement = memo(function LinkedRequirement({
  requirement,
  links: { navigation, context, onDetails }
}: {
  requirement: IdeaRequirement
  links: SpecificationDocumentLinks
}): React.JSX.Element {
  const selected = useIsSelected(navigation, requirement.id)
  return (
    <DocumentPart
      part={requirement.id}
      label={formatRequirementNumber(requirement.number)}
      className={`border-l-2 pl-3 ${selected ? 'border-foreground' : 'border-transparent'}`}
    >
      <AssistantMarkdown content={requirementMarkdown(requirement)} />
      <ExpandableDetails requirement={requirement} context={context} onDetails={onDetails} />
    </DocumentPart>
  )
})

function DocumentSection({
  section: { part, title, markdown, requirements },
  ...props
}: Pick<SpecificationDocumentProps, 'decisions' | 'questions' | 'links'> & {
  section: SpecificationSection
}): React.JSX.Element {
  return (
    <>
      <DocumentPart part={part} label={title}>
        <AssistantMarkdown content={`## ${title}\n\n${markdown}`} />
      </DocumentPart>
      {requirements?.map((requirement) =>
        props.links ? (
          <LinkedRequirement key={requirement.id} requirement={requirement} links={props.links} />
        ) : (
          <AssistantMarkdown
            key={requirement.id}
            content={`${requirementMarkdown(requirement)}\n\n${requirementLinksMarkdown(requirement, props)}`}
          />
        )
      )}
    </>
  )
}

function DocumentSources({
  content,
  decisions,
  conversations,
  onSource
}: Omit<SpecificationDocumentProps, 'content'> & {
  content: SpecificationContent
}): React.JSX.Element | null {
  const sources = [
    ...new Map(
      [
        ...content.sources,
        ...content.requirements.flatMap((requirement) =>
          requirementEvidence(requirement).map(({ source }) => source)
        ),
        ...decisions.flatMap((decision) => decision.sources)
      ].map((source) => [ideaSourceKey(source), source])
    ).values()
  ]
  if (!sources.length) return null
  return (
    <section aria-label="Source messages">
      <Text size="sm" className="!text-foreground-secondary">
        Source messages
      </Text>
      <SourceLinks sources={sources} conversations={conversations} onSource={onSource} />
    </section>
  )
}

export function SpecificationDocument(props: SpecificationDocumentProps): React.JSX.Element {
  const { content, questions, decisions } = props
  if (!content)
    return (
      <Text className="!text-foreground-secondary">
        Discuss the outcome in chat, then draft a specification. You can edit the generated document
        if needed.
      </Text>
    )
  return (
    <Stack component="article" gap="md" aria-label="Specification document">
      <div className="implementation-plan flex flex-col gap-6">
        {specificationSections(content, questions, decisions).map((section) => (
          <DocumentSection key={section.part} section={section} {...props} />
        ))}
      </div>
      <DocumentSources {...props} content={content} />
    </Stack>
  )
}
