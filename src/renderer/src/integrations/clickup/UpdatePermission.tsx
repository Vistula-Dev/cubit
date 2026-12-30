import { Button, Group, Stack, Text } from '@mantine/core'
import {
  taskSyncEvents,
  type StageUpdateTiming,
  type TaskSourceBinding
} from '../../../../shared/integrations/taskSources/externalTask'
import { buttonClass, secondaryClass } from '../../components/controlClasses'
import type { ProjectBindingProps } from '../taskSources/ListSyncFields'
import { stageLabels, statusLabel } from '../taskSources/statusLabel'

const choices: { when: StageUpdateTiming; label: string }[] = [
  { when: 'stage', label: 'Send right away' },
  { when: 'refresh', label: 'Wait for a refresh' }
]

function MappedStages({ lists }: Pick<TaskSourceBinding, 'lists'>): React.JSX.Element {
  return (
    <ul className="m-0 list-disc pl-5 text-sm">
      {lists.flatMap((list) =>
        taskSyncEvents
          .filter((stage) => list.mappings[stage])
          .map((stage) => (
            <li key={`${list.id}:${stage}`}>
              {lists.length > 1 && `${list.name}: `}
              {stageLabels[stage]} → {statusLabel(list.mappings[stage]!)}
            </li>
          ))
      )}
    </ul>
  )
}

/** Asks once per Project whether mapped statuses are sent right after a stage change. */
export function UpdatePermission({
  projectId,
  snapshot,
  run,
  busy,
  unframed = false
}: ProjectBindingProps & { unframed?: boolean }): React.JSX.Element | null {
  const project = snapshot.projects.find(({ id }) => id === projectId)
  const lists = project?.binding?.lists.filter(({ mappings }) => Object.keys(mappings).length) ?? []
  if (!project?.binding || !lists.length) return null
  const { stageUpdates } = project.binding
  return (
    <Stack
      role="group"
      aria-label={`When ${project.name} updates ClickUp`}
      gap="xs"
      className={unframed ? undefined : 'rounded border border-foreground-secondary/30 p-3'}
    >
      {stageUpdates ? (
        <Text size="sm">
          {stageUpdates === 'stage'
            ? 'Mapped statuses are sent right after a Work Item changes stage.'
            : 'Mapped statuses wait for the next refresh.'}
        </Text>
      ) : (
        <>
          <Text fw={600}>Update ClickUp right after each stage change in {project.name}?</Text>
          <MappedStages lists={lists} />
          <Text size="sm" className="!text-foreground-secondary">
            Everyone with access to a task sees its new status. Changes that already wait are sent
            with the next refresh.
          </Text>
        </>
      )}
      <Group gap="sm">
        {choices
          .filter(({ when }) => when !== stageUpdates)
          .map(({ when, label }) => (
            <Button
              key={when}
              className={when === 'stage' ? buttonClass : secondaryClass}
              disabled={busy}
              onClick={() => void run({ action: 'answerStageUpdates', projectId, when })}
            >
              {label}
            </Button>
          ))}
      </Group>
    </Stack>
  )
}
