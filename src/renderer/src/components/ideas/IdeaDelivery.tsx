import { Stack } from '@mantine/core'
import { useRef } from 'react'
import type { IdeaSource } from '../../../../shared/ideas/ideas'
import type { WorkItem } from '../../models/WorkItem'
import type { IdeaWorkspaceProps } from './ideaViewProps'
import { IdeaBreakdown } from './IdeaBreakdown'
import { IdeaClickUp } from '../../integrations/clickup/IdeaClickUp'
import { AcceptedWork } from './AcceptedWork'

interface DeliveryProps extends IdeaWorkspaceProps {
  workItems: WorkItem[]
  conversationId: string
  onOpenWorkItem: (id: string) => void
  onSource: (source: IdeaSource) => void
}

export function IdeaDelivery(props: DeliveryProps): React.JSX.Element {
  const breakdownRef = useRef<HTMLDivElement>(null)
  const reviewBreakdown = (): void => {
    breakdownRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    breakdownRef.current?.focus()
  }
  return (
    <Stack mt="xl">
      <div ref={breakdownRef} tabIndex={-1} className="outline-none">
        <IdeaBreakdown {...props} />
      </div>
      <IdeaClickUp idea={props.idea} state={props.state} />
      <AcceptedWork {...props} onReviewBreakdown={reviewBreakdown} />
    </Stack>
  )
}
