import { Tooltip } from '@mantine/core'
import {
  ArrowsClockwiseIcon,
  ClockCounterClockwiseIcon,
  ClockIcon,
  CpuIcon,
  FolderOpenIcon,
  GitBranchIcon,
  KeyIcon,
  LightningIcon,
  PaperclipIcon,
  type Icon
} from '@phosphor-icons/react'
import type {
  RetryApprovalStatus,
  RetrySummary as RetrySummaryData
} from '../../../../../shared/retrySummary'
import { providerIcons } from '../../modelTargets/providerIcons'
import { permissions } from '../composer/permissions'

const approvalLabels: Record<RetryApprovalStatus, string> = {
  stillApplies: 'Approvals still apply',
  lostAfterRestart: 'Approvals expired',
  notCarried: 'Approvals not carried over',
  none: 'No active approvals'
}

/** Text that shows its explanation in a tooltip on hover or keyboard focus. */
function ExplainedText({
  explanation,
  children
}: {
  explanation: string
  children: React.ReactNode
}): React.JSX.Element {
  return (
    <Tooltip
      label={explanation}
      multiline
      maw={320}
      events={{ hover: true, focus: true, touch: true }}
    >
      <span tabIndex={0} className="cursor-help underline decoration-dotted underline-offset-2">
        {children}
      </span>
    </Tooltip>
  )
}

function SummaryItem({
  icon: ItemIcon,
  label,
  value,
  explanation,
  invalid = false
}: {
  icon: Icon | (typeof providerIcons)[keyof typeof providerIcons]
  label: string
  value: string
  explanation?: string
  invalid?: boolean
}): React.JSX.Element {
  return (
    <div className="flex min-w-0 items-center gap-1.5">
      <dt className="flex shrink-0 text-foreground-secondary">
        <Tooltip label={label}>
          <span aria-label={label} role="img" className="flex">
            <ItemIcon aria-hidden size={14} />
          </span>
        </Tooltip>
      </dt>
      <dd className={invalid ? 'text-danger' : 'text-foreground'}>
        {explanation ? <ExplainedText explanation={explanation}>{value}</ExplainedText> : value}
      </dd>
    </div>
  )
}

export function RetrySummaryDetails({ summary }: { summary: RetrySummaryData }): React.JSX.Element {
  const { history, model, method, branch, accessLevel, timeLimit, attachments, approvals } = summary
  const turns = history.retainedTurns
  return (
    <dl className="flex flex-wrap gap-x-5 gap-y-2 text-xs">
      <SummaryItem
        icon={ClockCounterClockwiseIcon}
        label="History"
        value={turns ? `${turns} prior ${turns === 1 ? 'turn' : 'turns'}` : 'No prior turns'}
        explanation={history.description}
      />
      <SummaryItem
        icon={FolderOpenIcon}
        label="Workspace"
        value="Changes kept"
        explanation={summary.workspaceChangesNote}
      />
      <SummaryItem
        icon={model.providerId ? providerIcons[model.providerId] : CpuIcon}
        label="Model"
        value={model.label ?? 'Unavailable'}
        invalid={!model.available}
      />
      <SummaryItem
        icon={LightningIcon}
        label="Method"
        value={method.label}
        invalid={!method.available}
      />
      <SummaryItem
        icon={GitBranchIcon}
        label="Branch"
        value={branch.name ?? 'Unavailable'}
        invalid={!branch.available}
      />
      <SummaryItem
        icon={permissions[accessLevel.permission].icon}
        label="Access"
        value={accessLevel.label}
      />
      <SummaryItem
        icon={ClockIcon}
        label="Time limit"
        value={timeLimit.label}
        explanation={
          timeLimit.restartsPerTurn ? 'Each continued Turn starts its time again.' : undefined
        }
      />
      {attachments.files.length > 0 && (
        <SummaryItem
          icon={PaperclipIcon}
          label="Attached files"
          value={attachments.files.join(', ')}
          explanation="Attached files are not sent again."
        />
      )}
      {method.changes.length > 0 && (
        <SummaryItem
          icon={ArrowsClockwiseIcon}
          label="Skill changes"
          value={method.changes.map(({ name, kind }) => `${name} (${kind})`).join(', ')}
        />
      )}
      <SummaryItem
        icon={KeyIcon}
        label="Approvals"
        value={approvalLabels[approvals.status]}
        explanation={approvals.message}
      />
    </dl>
  )
}
