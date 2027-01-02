import { Divider, Stack, Title } from '@mantine/core'
import type { ConversationSummary } from '../../../shared/conversations'
import type { Idea } from '../../../shared/ideas/ideas'
import { dayBefore } from '../../../shared/localDay'
import type { Project } from '../../../shared/projects'
import { useActiveWork } from '../components/activeWork/useActiveWork'
import { BriefingSection } from '../components/briefing/BriefingSection'
import { summarizeBriefing } from '../components/briefing/briefingSummary'
import { useLocalDay } from '../components/briefing/useLocalDay'
import { useUnreadSources } from '../components/briefing/useUnreadSources'
import type { TabLink } from '../components/inbox/inboxEntry'
import { useAttention } from '../components/inbox/useAttention'
import { useOpenPlace } from '../components/navigation/placeContext'
import { useTabActive } from '../components/workbench/tabContext'
import type { TabContent } from '../models/workbenchTabs'
import type { WorkItem } from '../models/WorkItem'

interface DailyBriefingViewProps {
  projects: Project[]
  workItems: WorkItem[]
  ideas: Idea[]
  conversations: ConversationSummary[]
  onOpenTab: (content: TabContent) => void
}

function BriefingDays({
  today,
  onOpenTab,
  ...records
}: DailyBriefingViewProps & { today: string }): React.JSX.Element {
  const openPlace = useOpenPlace()
  const { entries, incomplete } = useAttention()
  const { work, unavailable } = useActiveWork()
  const unread = useUnreadSources({
    projects: records.projects,
    workItems: records.workItems,
    inboxIncomplete: incomplete,
    activeWorkUnavailable: unavailable
  })
  const briefing = summarizeBriefing({ ...records, attention: entries, activeWork: work }, today)
  const open = (link: TabLink): void => {
    if (link.kind === 'tab') onOpenTab(link.content)
    else void openPlace(link.place)
  }
  return (
    <>
      <BriefingSection
        day={dayBefore(today)}
        empty="Nothing happened yesterday"
        groups={briefing.yesterday}
        onOpen={open}
        showTimes
        title="Yesterday"
        unread={unread.yesterday}
      />
      <Divider className="!border-foreground-secondary/20" />
      <BriefingSection
        day={today}
        empty="Nothing planned for today"
        groups={briefing.today}
        onOpen={open}
        title="Today"
        unread={unread.today}
      />
    </>
  )
}

function CurrentBriefing(props: DailyBriefingViewProps): React.JSX.Element {
  const { today, timeZone } = useLocalDay()
  // Another time zone moves events to other days, even while the date stays the same.
  return <BriefingDays key={timeZone} today={today} {...props} />
}

/** What happened yesterday and what waits today. Reading it changes nothing. */
export default function DailyBriefingView(props: DailyBriefingViewProps): React.JSX.Element {
  const active = useTabActive()
  return (
    <main className="mx-auto max-w-3xl p-3">
      <Stack gap="lg">
        <Title order={1}>Daily briefing</Title>
        {active && <CurrentBriefing {...props} />}
      </Stack>
    </main>
  )
}
