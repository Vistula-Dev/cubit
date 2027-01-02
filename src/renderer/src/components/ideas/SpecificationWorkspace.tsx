import { Text } from '@mantine/core'
import {
  CaretLineLeftIcon,
  CaretLineRightIcon,
  ListBulletsIcon,
  SidebarSimpleIcon
} from '@phosphor-icons/react'
import { useEffect, useState, type RefObject } from 'react'
import type { IdeaRequirement } from '../../../../shared/ideas/ideaEvidence'
import type { Idea, IdeaSource, SpecificationContent } from '../../../../shared/ideas/ideas'
import { formatRequirementLabel } from '../../../../shared/ideas/specificationIds'
import { ideaTabKeys } from './ideaViewProps'
import { RequirementDetails, type RequirementContext } from './RequirementDetails'
import { SpecificationDocument } from './SpecificationDocument'
import { SpecificationNavigation } from './SpecificationNavigation'
import { SpecificationOutline } from './SpecificationOutline'
import { specificationSections } from './specificationSections'
import { SpecificationSidePanel } from './SpecificationSidePanel'
import { useSidePanel } from './useSidePanel'
import { useSelectedRequirement } from './useSelectedRequirement'
import { useSpecificationReading } from './useSpecificationReading'

/** Both panels and a readable line of text fit beside each other from this width. */
const wideWidth = 800

function useIsWide(element: RefObject<HTMLElement | null>): boolean {
  const [wide, setWide] = useState(true)
  useEffect(() => {
    if (!element.current) return
    const observer = new ResizeObserver(([{ contentRect }]) => {
      // A hidden view has no width to judge by.
      if (contentRect.width) setWide(contentRect.width >= wideWidth)
    })
    observer.observe(element.current)
    return () => observer.disconnect()
  }, [element])
  return wide
}

function SelectedRequirement({
  navigation,
  requirements,
  context
}: {
  navigation: SpecificationNavigation
  requirements: IdeaRequirement[]
  context: RequirementContext
}): React.JSX.Element {
  const selected = useSelectedRequirement(navigation)
  const requirement = requirements.find(({ id }) => id === selected)
  if (!requirement)
    return (
      <Text size="sm" className="!text-foreground-secondary">
        Select a requirement to see its evidence and links.
      </Text>
    )
  return (
    <>
      <Text size="sm" fw={600} mb="sm" className="line-clamp-4 break-words">
        {formatRequirementLabel(requirement)}
      </Text>
      <RequirementDetails requirement={requirement} context={context} />
    </>
  )
}

/** The document between its outline and the details of the selected requirement. */
export function SpecificationWorkspace({
  content,
  decisions,
  onSource,
  ...linked
}: Omit<RequirementContext, 'decisions' | 'onSource'> & {
  content: SpecificationContent
  decisions: Array<Pick<Idea['findings'][number], 'id' | 'text' | 'sources'>>
  onSource: (source: IdeaSource, requirement?: IdeaRequirement) => void
}): React.JSX.Element {
  const [navigation] = useState(() => new SpecificationNavigation())
  const { root, goTo } = useSpecificationReading(navigation)
  const wide = useIsWide(root)
  const outline = useSidePanel(ideaTabKeys.outline, wide)
  const details = useSidePanel(ideaTabKeys.requirementDetails, wide)
  const context: RequirementContext = { ...linked, decisions, onSource }
  const { requirements } = content
  const go = (part: string): void => {
    if (requirements.some(({ id }) => id === part)) navigation.select(part)
    goTo(part)
    // The outline would cover the text it leads to.
    if (outline.over) outline.setOpen(false)
  }
  const showDetails = (requirementId: string): void => {
    navigation.select(requirementId)
    details.setOpen(true)
  }
  return (
    <div ref={root} className="flex gap-4">
      <SpecificationSidePanel
        side="left"
        label="Specification outline"
        title="Outline"
        icon={<ListBulletsIcon aria-hidden size={18} />}
        closeIcon={<CaretLineLeftIcon aria-hidden size={18} />}
        panel={outline}
      >
        <SpecificationOutline
          sections={specificationSections(content, linked.questions, decisions)}
          navigation={navigation}
          onGo={go}
        />
      </SpecificationSidePanel>
      <div className="min-w-0 flex-1">
        <SpecificationDocument
          content={content}
          questions={linked.questions}
          decisions={decisions}
          conversations={linked.conversations}
          onSource={onSource}
          links={{ navigation, context, onDetails: showDetails }}
        />
      </div>
      <SpecificationSidePanel
        side="right"
        label="Requirement details"
        title="Details"
        icon={<SidebarSimpleIcon aria-hidden mirrored size={18} />}
        closeIcon={<CaretLineRightIcon aria-hidden size={18} />}
        panel={details}
      >
        <SelectedRequirement
          navigation={navigation}
          requirements={requirements}
          context={context}
        />
      </SpecificationSidePanel>
    </div>
  )
}
