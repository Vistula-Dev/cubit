import {
  Button,
  Group,
  Modal,
  MultiSelect,
  Select,
  Stack,
  Text,
  Textarea,
  TextInput,
  Tooltip
} from '@mantine/core'
import {
  ArrowsClockwiseIcon,
  ArrowsMergeIcon,
  ArrowsSplitIcon,
  TrashIcon
} from '@phosphor-icons/react'
import { useState } from 'react'
import type { BreakdownContent, TicketProposal } from '../../../../shared/ideas/ideaDelivery'
import type { SpecificationRevision } from '../../../../shared/ideas/ideas'
import { formatRequirementLabel } from '../../../../shared/ideas/specificationIds'
import { IconButton } from '../IconButton'
import { buttonClass, inputClasses } from '../controlClasses'

interface ReferenceOption {
  id: string
  text: string
}

function References({
  label,
  name,
  options,
  selected,
  editing,
  onChange
}: {
  label: string
  name: string
  options: ReferenceOption[]
  selected: string[]
  editing: boolean
  onChange: () => void
}): React.JSX.Element {
  const [values, setValues] = useState(selected)
  return (
    <>
      <div hidden={!editing}>
        <MultiSelect
          label={label}
          classNames={inputClasses}
          data={options.map(({ id, text }) => ({ value: id, label: text }))}
          value={values}
          onChange={(next) => {
            setValues(next)
            onChange()
          }}
          searchable
          clearable
          comboboxProps={{ withinPortal: false }}
        />
      </div>
      {values.map((value) => (
        <input key={value} type="hidden" name={name} value={value} />
      ))}
      {!editing && (
        <div>
          <Text size="sm" fw={600}>
            {label}
          </Text>
          <Text size="sm" className="!text-foreground-secondary">
            {values
              .map((id) => options.find((option) => option.id === id)?.text ?? id)
              .join(', ') || 'None'}
          </Text>
        </div>
      )}
    </>
  )
}

function TicketReferences({
  ticket,
  content,
  revision,
  editing,
  onChange
}: {
  ticket: TicketProposal
  content: BreakdownContent
  revision: SpecificationRevision
  editing: boolean
  onChange: () => void
}): React.JSX.Element {
  return (
    <>
      <References
        label="Requirement references"
        name={`${ticket.id}:requirements`}
        options={revision.content.requirements.map((requirement) => ({
          id: requirement.id,
          text: formatRequirementLabel(requirement)
        }))}
        selected={ticket.requirementIds}
        editing={editing}
        onChange={onChange}
      />
      <References
        label="Decision references"
        name={`${ticket.id}:decisions`}
        options={revision.decisions}
        selected={ticket.decisionIds}
        editing={editing}
        onChange={onChange}
      />
      <References
        label="Required code blockers"
        name={`${ticket.id}:blockers`}
        options={content.tickets
          .filter(({ id }) => id !== ticket.id)
          .map(({ id, title }) => ({ id, text: title }))}
        selected={ticket.blockers.map(({ ticketId }) => ticketId)}
        editing={editing}
        onChange={onChange}
      />
    </>
  )
}

function TicketReadOnly({ ticket }: { ticket: TicketProposal }): React.JSX.Element {
  return (
    <Stack gap="xs">
      <div>
        <Text size="sm" fw={600}>
          Objective
        </Text>
        <Text className="whitespace-pre-wrap">{ticket.objective || 'None'}</Text>
      </div>
      <div>
        <Text size="sm" fw={600}>
          Scope exclusions
        </Text>
        <Text className="whitespace-pre-wrap">{ticket.exclusions || 'None'}</Text>
      </div>
      <div>
        <Text size="sm" fw={600}>
          Acceptance criteria
        </Text>
        {ticket.acceptanceCriteria.map((criterion, index) => (
          <Text key={index}>• {criterion}</Text>
        ))}
      </div>
    </Stack>
  )
}

function TicketText({
  ticket,
  editing
}: {
  ticket: TicketProposal
  editing: boolean
}): React.JSX.Element {
  return (
    <>
      <Stack gap="xs" hidden={!editing}>
        <TextInput
          label="Ticket title"
          name={`${ticket.id}:title`}
          defaultValue={ticket.title}
          required
          maxLength={200}
          classNames={inputClasses}
        />
        <Textarea
          label="Objective"
          name={`${ticket.id}:objective`}
          defaultValue={ticket.objective}
          required
          autosize
          classNames={inputClasses}
        />
        <Textarea
          label="Scope exclusions"
          name={`${ticket.id}:exclusions`}
          defaultValue={ticket.exclusions}
          autosize
          classNames={inputClasses}
        />
        <Textarea
          label="Acceptance criteria (one per line)"
          name={`${ticket.id}:criteria`}
          defaultValue={ticket.acceptanceCriteria.join('\n')}
          required
          autosize
          classNames={inputClasses}
        />
      </Stack>
      {!editing && <TicketReadOnly ticket={ticket} />}
    </>
  )
}

interface TicketActionsProps {
  ticket: TicketProposal
  content: BreakdownContent
  editing: boolean
  onSplit: () => void
  onRemove: () => void
  onMerge: (target: string) => void
}

function MergeDialog({
  ticket,
  content,
  opened,
  onClose,
  onMerge
}: TicketActionsProps & { opened: boolean; onClose: () => void }): React.JSX.Element {
  const [target, setTarget] = useState<string | null>(null)
  return (
    <Modal
      opened={opened}
      onClose={onClose}
      title="Merge ticket"
      centered
      size="sm"
      classNames={{
        content: '!bg-background !text-foreground',
        header: '!bg-background !text-foreground',
        close: 'sidebar-button'
      }}
    >
      <Stack>
        <Select
          label="Merge into"
          data={content.tickets
            .filter(({ id }) => id !== ticket.id)
            .map(({ id, title }) => ({ value: id, label: title }))}
          value={target}
          onChange={setTarget}
          classNames={inputClasses}
          comboboxProps={{ withinPortal: false }}
        />
        <Button
          className={buttonClass}
          disabled={!target}
          onClick={() => {
            if (target) onMerge(target)
            onClose()
          }}
        >
          Merge
        </Button>
      </Stack>
    </Modal>
  )
}

function TicketActions(props: TicketActionsProps): React.JSX.Element {
  const [opened, setOpened] = useState(false)
  return (
    <>
      <Group gap={2} wrap="nowrap">
        <IconButton
          label="Split ticket"
          icon={<ArrowsSplitIcon aria-hidden size={18} />}
          disabled={!props.editing}
          onClick={props.onSplit}
        />
        <IconButton
          label="Merge ticket"
          icon={<ArrowsMergeIcon aria-hidden size={18} />}
          disabled={!props.editing || props.content.tickets.length < 2}
          onClick={() => setOpened(true)}
        />
        <IconButton
          label="Remove ticket"
          icon={<TrashIcon aria-hidden size={18} />}
          disabled={!props.editing || props.content.tickets.length < 2}
          onClick={props.onRemove}
        />
      </Group>
      {opened && <MergeDialog {...props} opened onClose={() => setOpened(false)} />}
    </>
  )
}

export function TicketFields(
  props: TicketActionsProps & { revision: SpecificationRevision; onChange: () => void }
): React.JSX.Element {
  return (
    <section
      aria-label={`Ticket: ${props.ticket.title || 'New ticket'}`}
      className="min-w-0 rounded border border-foreground-secondary/40 p-3"
    >
      <Stack gap="xs">
        <Group justify="space-between" wrap="nowrap">
          <Tooltip label={`Ticket ID: ${props.ticket.id}`}>
            <Text fw={600} className="min-w-0 break-words" tabIndex={0}>
              {props.ticket.title || 'New ticket'}
            </Text>
          </Tooltip>
          <TicketActions {...props} />
        </Group>
        <TicketText ticket={props.ticket} editing={props.editing} />
        <TicketReferences {...props} />
      </Stack>
    </section>
  )
}

function CoverageFields({
  requirement,
  deferral,
  editing,
  onChange
}: {
  requirement: ReferenceOption
  deferral: BreakdownContent['deferrals'][number] | undefined
  editing: boolean
  onChange: () => void
}): React.JSX.Element {
  return (
    <div hidden={!editing}>
      <Select
        label="Coverage disposition"
        aria-label={`Coverage disposition: ${requirement.text}`}
        name={`${requirement.id}:coverage`}
        defaultValue={deferral?.kind ?? ''}
        data={[
          { value: '', label: 'Covered by tickets' },
          { value: 'deferred', label: 'Explicitly deferred' },
          { value: 'gap', label: 'Coverage gap' }
        ]}
        allowDeselect={false}
        onChange={onChange}
        classNames={inputClasses}
      />
      <Textarea
        label="Deferral or gap reason"
        name={`${requirement.id}:reason`}
        defaultValue={deferral?.reason ?? ''}
        autosize
        classNames={inputClasses}
      />
    </div>
  )
}

function RequirementCoverage({
  requirement,
  content,
  editing,
  onChange
}: {
  requirement: ReferenceOption
  content: BreakdownContent
  editing: boolean
  onChange: () => void
}): React.JSX.Element {
  const deferral = content.deferrals.find(({ requirementId }) => requirementId === requirement.id)
  const covered = content.tickets.filter((ticket) => ticket.requirementIds.includes(requirement.id))
  return (
    <Stack
      gap={4}
      className="rounded border border-foreground-secondary/20 bg-background-secondary p-3"
    >
      <Text fw={600}>{requirement.text}</Text>
      <Text size="sm" className="!text-foreground-secondary">
        {covered.length
          ? `Covered by: ${covered.map(({ title }) => title).join(', ')}`
          : 'Uncovered requirement'}
      </Text>
      {!editing && deferral && (
        <Text size="sm">
          {deferral.kind === 'gap' ? 'Coverage gap' : 'Deferred'}: {deferral.reason}
        </Text>
      )}
      <CoverageFields {...{ requirement, deferral, editing, onChange }} />
    </Stack>
  )
}

export function BreakdownCoverage({
  revision,
  content,
  editing,
  onChange,
  onRefresh
}: {
  revision: SpecificationRevision
  content: BreakdownContent
  editing: boolean
  onChange: () => void
  onRefresh: () => void
}): React.JSX.Element {
  return (
    <Stack>
      <Group justify="space-between" wrap="nowrap">
        <Text fw={600}>Requirement coverage and deferrals</Text>
        <IconButton
          label="Refresh coverage preview"
          icon={<ArrowsClockwiseIcon aria-hidden size={18} />}
          disabled={!editing}
          onClick={onRefresh}
        />
      </Group>
      {revision.content.requirements.map((requirement) => (
        <RequirementCoverage
          key={requirement.id}
          requirement={{ id: requirement.id, text: formatRequirementLabel(requirement) }}
          content={content}
          editing={editing}
          onChange={onChange}
        />
      ))}
    </Stack>
  )
}
