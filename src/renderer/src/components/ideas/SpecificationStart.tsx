import { Button, Stack, Text } from '@mantine/core'
import { ListChecksIcon, PencilSimpleIcon, SparkleIcon } from '@phosphor-icons/react'
import { useEffect, useId, useRef, useState } from 'react'
import type { Idea } from '../../../../shared/ideas/ideas'
import type { SpecificationDraft } from '../../../../shared/ideas/specificationDraft'
import {
  specificationIdsPerRequest,
  type SpecificationRecordId
} from '../../../../shared/ideas/specificationIds'
import {
  outlineDraft,
  specificationOutline,
  type AwaitingText
} from '../../../../shared/ideas/specificationOutline'
import { buttonClass, secondaryClass } from '../controlClasses'

interface StartChoiceProps {
  label: string
  icon: React.ReactNode
  description: string
  primary?: boolean
  disabled: boolean
  loading?: boolean
  onClick: () => void
}

function StartChoice({
  label,
  icon,
  description,
  primary = false,
  disabled,
  loading,
  onClick
}: StartChoiceProps): React.JSX.Element {
  const descriptionId = useId()
  return (
    <Stack gap={4}>
      <Button
        className={primary ? buttonClass : secondaryClass}
        aria-describedby={descriptionId}
        leftSection={icon}
        disabled={disabled}
        loading={loading}
        onClick={onClick}
      >
        {label}
      </Button>
      <Text id={descriptionId} size="sm" ta="center" className="!text-foreground-secondary">
        {description}
      </Text>
    </Stack>
  )
}

/** Requirements keep the numbers that the main process gives them, so an outline asks for its own. */
async function allocateRecords(
  ideaId: string,
  count: number
): Promise<{ requirements: SpecificationRecordId[]; criteria: SpecificationRecordId[] }> {
  const requirements: SpecificationRecordId[] = []
  const criteria: SpecificationRecordId[] = []
  while (requirements.length < count) {
    const size = Math.min(specificationIdsPerRequest, count - requirements.length)
    const reply = await window.api.ideas.request({
      action: 'allocateSpecificationIds',
      ideaId,
      requirements: size,
      criteria: size
    })
    if (!reply.ok) throw new Error(reply.error)
    requirements.push(...reply.requirements)
    criteria.push(...reply.criteria)
  }
  return { requirements, criteria }
}

type OutlineHandler = (content: SpecificationDraft, awaiting: AwaitingText[]) => void

function useOutline(
  idea: Idea,
  onOutline: OutlineHandler
): { outlining: boolean; error: string | null; startOutline: () => Promise<void> } {
  const [outlining, setOutlining] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // The start page closes when another view saves a revision, which the outline must not cover.
  const open = useRef(false)
  useEffect(() => {
    open.current = true
    return () => {
      open.current = false
    }
  }, [])
  const startOutline = async (): Promise<void> => {
    setOutlining(true)
    setError(null)
    const outline = specificationOutline(idea)
    await allocateRecords(idea.id, outline.requirements.length)
      .then(({ requirements, criteria }) => {
        if (open.current) onOutline(outlineDraft(outline, requirements, criteria), outline.awaiting)
      })
      .catch(() => setError('The outline could not be created.'))
      .finally(() => setOutlining(false))
  }
  return { outlining, error, startOutline }
}

/** The choices for an Idea without a Specification. Only the first one contacts a provider. */
export function SpecificationStart({
  idea,
  unavailable,
  onGenerate,
  onManual,
  onOutline
}: {
  idea: Idea
  /** Why no draft can be generated now. */
  unavailable: string | null
  onGenerate: () => void
  onManual: () => void
  onOutline: OutlineHandler
}): React.JSX.Element {
  const { outlining, error, startOutline } = useOutline(idea, onOutline)
  const disabled = idea.archived || outlining
  return (
    <Stack component="section" aria-label="Start a specification" gap="lg" maw={420} mx="auto">
      <StartChoice
        label="Generate with AI"
        icon={<SparkleIcon aria-hidden size={16} />}
        description={unavailable ?? 'Drafts every section from your discussion.'}
        primary={!unavailable}
        disabled={disabled || !!unavailable}
        onClick={onGenerate}
      />
      <StartChoice
        label="Write manually"
        icon={<PencilSimpleIcon aria-hidden size={16} />}
        description="Opens an empty draft."
        disabled={disabled}
        onClick={onManual}
      />
      <StartChoice
        label="Start from decisions"
        icon={<ListChecksIcon aria-hidden size={16} />}
        description="Sorts your objective and adopted decisions into an outline, without AI."
        disabled={disabled}
        loading={outlining}
        onClick={() => void startOutline()}
      />
      {error && <Text role="alert">{error}</Text>}
    </Stack>
  )
}
