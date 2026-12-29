import { Anchor, Badge, Button, Code, Group, Stack, Text } from '@mantine/core'
import { GitDiffIcon } from '@phosphor-icons/react'
import type { ConversationActivity, PermissionDecision } from '../../../../shared/conversations'
import {
  hasPermissionOperationDetails,
  permissionDecisionLabel,
  permissionOperationTitle,
  type PermissionOperation,
  type PermissionOperationPath,
  type PermissionProposedChange
} from '../../../../shared/permissionOperation'
import { buttonClass } from '../controlClasses'

export type PermissionHandler = (id: string, decision: PermissionDecision) => Promise<void>

export interface PermissionRequestProps {
  activity: ConversationActivity
  onPermission?: PermissionHandler
  allowForRun?: boolean
  onOpenDiff?: (diff: string, file?: string) => void
  ref?: React.Ref<HTMLDetailsElement>
}

function PermissionField({
  label,
  boldLabel = false,
  children
}: {
  label: string
  boldLabel?: boolean
  children: React.ReactNode
}): React.JSX.Element {
  return (
    <Stack className="min-w-0" gap={2}>
      <Text className="!text-foreground-secondary" fw={boldLabel ? 600 : undefined} size="xs">
        {label}
      </Text>
      {children}
    </Stack>
  )
}

function PermissionDirectory({ directory }: { directory: string }): React.JSX.Element {
  return (
    <PermissionField label="Directory">
      <Code className="block max-w-full overflow-x-auto whitespace-pre !bg-background !text-foreground">
        {directory}
      </Code>
    </PermissionField>
  )
}

function PermissionCommand({ command }: { command: string }): React.JSX.Element {
  return (
    <PermissionField label="Command">
      <Code
        block
        className="max-h-48 max-w-full overflow-auto whitespace-pre !bg-background !text-foreground"
      >
        {command}
      </Code>
    </PermissionField>
  )
}

function PermissionPathRow({
  entry,
  diff,
  onOpenDiff
}: {
  entry: PermissionOperationPath
  diff?: string
  onOpenDiff?: (diff: string, file?: string) => void
}): React.JSX.Element {
  return (
    <Group gap="xs" wrap="wrap">
      {diff && onOpenDiff ? (
        <Anchor
          className="!font-mono !text-xs !text-foreground underline"
          component="button"
          onClick={() => onOpenDiff(diff, entry.path)}
          type="button"
        >
          {entry.path}
        </Anchor>
      ) : (
        <Code className="!bg-background !text-foreground">{entry.path}</Code>
      )}
      {entry.outsideWorkspace && (
        <Badge className="!bg-danger !text-foreground" size="xs">
          Outside working directory
        </Badge>
      )}
    </Group>
  )
}

function PermissionPaths({
  paths,
  proposedChange,
  onOpenDiff
}: {
  paths: PermissionOperationPath[]
  proposedChange?: PermissionProposedChange
  onOpenDiff?: (diff: string, file?: string) => void
}): React.JSX.Element {
  const diff = proposedChange?.diff
  return (
    <Stack gap={4}>
      <Group gap="xs" justify="space-between">
        <Text className="!text-foreground-secondary" size="xs">
          {paths.length === 1 ? 'File' : 'Files'}
        </Text>
        {diff && onOpenDiff && (
          <Anchor
            className="inline-flex items-center gap-1 !text-xs !text-foreground underline"
            component="button"
            onClick={() => onOpenDiff(diff)}
            type="button"
          >
            <GitDiffIcon aria-hidden size={14} />
            View proposed change
          </Anchor>
        )}
      </Group>
      <Stack gap={4}>
        {paths.map((entry) => (
          <PermissionPathRow key={entry.path} diff={diff} entry={entry} onOpenDiff={onOpenDiff} />
        ))}
      </Stack>
    </Stack>
  )
}

function PermissionOperationDetails({
  operation,
  onOpenDiff
}: {
  operation: PermissionOperation
  onOpenDiff?: (diff: string, file?: string) => void
}): React.JSX.Element {
  return (
    <Stack gap="xs">
      {operation.paths && operation.paths.length > 0 && (
        <PermissionPaths
          onOpenDiff={onOpenDiff}
          paths={operation.paths}
          proposedChange={operation.proposedChange}
        />
      )}
      {operation.command && <PermissionCommand command={operation.command} />}
      {operation.directory && <PermissionDirectory directory={operation.directory} />}
    </Stack>
  )
}

function PermissionExplanation({ explanation }: { explanation: string }): React.JSX.Element {
  return (
    <PermissionField boldLabel label="Agent's explanation">
      <Text className="whitespace-pre-wrap !text-foreground" size="sm">
        {explanation}
      </Text>
    </PermissionField>
  )
}

function PermissionControls({
  activityId,
  onPermission,
  allowForRun
}: {
  activityId: string
  onPermission: PermissionHandler
  allowForRun: boolean
}): React.JSX.Element {
  return (
    <Group mt="xs">
      <Button className={buttonClass} onClick={() => void onPermission(activityId, 'allowOnce')}>
        Allow once
      </Button>
      <Button
        className={buttonClass}
        disabled={!allowForRun}
        onClick={() => void onPermission(activityId, 'allowForRun')}
      >
        Allow for Run
      </Button>
      <Button
        className="!bg-background !text-foreground"
        onClick={() => void onPermission(activityId, 'deny')}
        variant="default"
      >
        Deny
      </Button>
    </Group>
  )
}

export function PermissionRequest({
  ref,
  activity,
  onPermission,
  allowForRun = false,
  onOpenDiff
}: PermissionRequestProps): React.JSX.Element {
  const operation = activity.permissionOperation
  const isPending = activity.status === 'pending'
  const title = operation ? permissionOperationTitle(operation) : activity.title
  const badge = activity.permissionDecision
    ? permissionDecisionLabel(activity.permissionDecision)
    : activity.status
  const hasDetails = operation ? hasPermissionOperationDetails(operation) : false

  return (
    <details
      ref={ref}
      className="min-w-0 rounded-sm bg-background-secondary px-3 py-2"
      open={isPending ? true : undefined}
    >
      <summary className="cursor-pointer">
        <Badge className="!bg-background !text-foreground" mr="xs">
          {badge}
        </Badge>
        {title}
      </summary>
      <Stack className="min-w-0" gap="xs" mt="xs">
        {hasDetails && operation ? (
          <PermissionOperationDetails onOpenDiff={onOpenDiff} operation={operation} />
        ) : (
          <Text className="!text-foreground-secondary" size="sm">
            Details are not available
          </Text>
        )}
        {operation?.explanation && <PermissionExplanation explanation={operation.explanation} />}
        {isPending && onPermission && (
          <PermissionControls
            activityId={activity.id}
            allowForRun={allowForRun}
            onPermission={onPermission}
          />
        )}
      </Stack>
    </details>
  )
}
