import { Button, Group, Stack, Text, Textarea, TextInput } from '@mantine/core'
import type { BreakdownContent, TicketProposal } from '../../../shared/ideaDelivery'
import type { SpecificationRevision } from '../../../shared/ideas'
import { ideaButtonClass, ideaInputClasses } from '../utils/ideaForms'

interface ReferenceOption {
  id: string
  text: string
}
function References({
  label,
  name,
  options,
  selected
}: {
  label: string
  name: string
  options: ReferenceOption[]
  selected: string[]
}): React.JSX.Element {
  return (
    <label className="flex flex-col gap-1 text-sm text-foreground">
      {label}
      <select
        multiple
        name={name}
        aria-label={label}
        defaultValue={selected}
        className="rounded border border-foreground-secondary/40 bg-background p-2 text-foreground"
      >
        {options.map(({ id, text }) => (
          <option key={id} value={id}>
            {text}
          </option>
        ))}
      </select>
    </label>
  )
}
function TicketReferences({
  ticket,
  content,
  revision
}: {
  ticket: TicketProposal
  content: BreakdownContent
  revision: SpecificationRevision
}): React.JSX.Element {
  return (
    <>
      <References
        label="Requirement references"
        name={`${ticket.id}:requirements`}
        options={revision.content.requirements}
        selected={ticket.requirementIds}
      />
      <References
        label="Decision references"
        name={`${ticket.id}:decisions`}
        options={revision.decisions}
        selected={ticket.decisionIds}
      />
      <References
        label="Required code blockers"
        name={`${ticket.id}:blockers`}
        options={content.tickets
          .filter(({ id }) => id !== ticket.id)
          .map(({ id, title }) => ({ id, text: title }))}
        selected={ticket.blockers.map(({ ticketId }) => ticketId)}
      />
    </>
  )
}
function TicketText({ ticket }: { ticket: TicketProposal }): React.JSX.Element {
  return (
    <>
      <Text size="xs">Stable ticket ID: {ticket.id}</Text>
      <TextInput
        label="Ticket title"
        name={`${ticket.id}:title`}
        defaultValue={ticket.title}
        required
        maxLength={200}
        classNames={ideaInputClasses}
      />
      <Textarea
        label="Objective"
        name={`${ticket.id}:objective`}
        defaultValue={ticket.objective}
        required
        autosize
        classNames={ideaInputClasses}
      />
      <Textarea
        label="Scope exclusions"
        name={`${ticket.id}:exclusions`}
        defaultValue={ticket.exclusions}
        autosize
        classNames={ideaInputClasses}
      />
      <Textarea
        label="Acceptance criteria (one per line)"
        name={`${ticket.id}:criteria`}
        defaultValue={ticket.acceptanceCriteria.join('\n')}
        required
        autosize
        classNames={ideaInputClasses}
      />
    </>
  )
}
interface TicketActionsProps {
  ticket: TicketProposal
  content: BreakdownContent
  onSplit: () => void
  onRemove: () => void
  onMerge: (target: string) => void
}
function TicketActions({
  ticket,
  content,
  onSplit,
  onRemove,
  onMerge
}: TicketActionsProps): React.JSX.Element {
  return (
    <>
      <Group>
        <Button type="button" className={ideaButtonClass} onClick={onSplit}>
          Split ticket
        </Button>
        <Button
          type="button"
          className={ideaButtonClass}
          onClick={onRemove}
          disabled={content.tickets.length < 2}
        >
          Remove ticket
        </Button>
      </Group>
      <label className="text-sm text-foreground">
        Merge into
        <select
          aria-label="Merge into"
          defaultValue=""
          className="ml-2 rounded border border-foreground-secondary/40 bg-background p-1 text-foreground"
          onChange={(event) => {
            if (event.target.value) onMerge(event.target.value)
          }}
        >
          <option value="">Choose ticket</option>
          {content.tickets
            .filter(({ id }) => id !== ticket.id)
            .map(({ id, title }) => (
              <option key={id} value={id}>
                {title}
              </option>
            ))}
        </select>
      </label>
    </>
  )
}
export function TicketFields({
  ticket,
  content,
  revision,
  onSplit,
  onRemove,
  onMerge
}: {
  ticket: TicketProposal
  content: BreakdownContent
  revision: SpecificationRevision
  onSplit: () => void
  onRemove: () => void
  onMerge: (target: string) => void
}): React.JSX.Element {
  return (
    <fieldset className="min-w-0 rounded border border-foreground-secondary/40 p-3">
      <legend>{ticket.title || 'New ticket'}</legend>
      <Stack gap="xs">
        <TicketText ticket={ticket} />
        <TicketReferences ticket={ticket} content={content} revision={revision} />
        <TicketActions
          ticket={ticket}
          content={content}
          onSplit={onSplit}
          onRemove={onRemove}
          onMerge={onMerge}
        />
      </Stack>
    </fieldset>
  )
}
function RequirementCoverage({
  requirement,
  content
}: {
  requirement: ReferenceOption
  content: BreakdownContent
}): React.JSX.Element {
  const deferral = content.deferrals.find(({ requirementId }) => requirementId === requirement.id)
  const covered = content.tickets.filter((ticket) => ticket.requirementIds.includes(requirement.id))
  return (
    <Stack gap={4}>
      <Text fw={600}>{requirement.text}</Text>
      <Text size="sm">
        {covered.length
          ? `Covered by: ${covered.map(({ title }) => title).join(', ')}`
          : 'Uncovered requirement'}
      </Text>
      <label className="text-sm text-foreground">
        Coverage disposition
        <select
          aria-label={`Coverage disposition: ${requirement.text}`}
          name={`${requirement.id}:coverage`}
          defaultValue={deferral?.kind ?? ''}
          className="ml-2 rounded border border-foreground-secondary/40 bg-background p-1 text-foreground"
        >
          <option value="">Covered by tickets</option>
          <option value="deferred">Explicitly deferred</option>
          <option value="gap">Coverage gap</option>
        </select>
      </label>
      <Textarea
        label="Deferral or gap reason"
        name={`${requirement.id}:reason`}
        defaultValue={deferral?.reason ?? ''}
        autosize
        classNames={ideaInputClasses}
      />
    </Stack>
  )
}
export function BreakdownCoverage({
  revision,
  content
}: {
  revision: SpecificationRevision
  content: BreakdownContent
}): React.JSX.Element {
  return (
    <Stack>
      <Text fw={600}>Requirement coverage and deferrals</Text>
      {revision.content.requirements.map((requirement) => (
        <RequirementCoverage key={requirement.id} requirement={requirement} content={content} />
      ))}
    </Stack>
  )
}
