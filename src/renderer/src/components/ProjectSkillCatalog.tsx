import { Accordion, Badge, Button, Code, Group, Stack, Text, TextInput } from '@mantine/core'
import {
  CheckCircleIcon,
  ChatCircleIcon,
  MagnifyingGlassIcon,
  WarningCircleIcon
} from '@phosphor-icons/react'
import { useState, type ReactNode } from 'react'
import type { ConversationReply } from '../../../shared/conversations'

export type SkillCompatibility = NonNullable<
  Extract<ConversationReply, { ok: true }>['compatibility']
>[number]
type SkillAvailability = 'ready' | 'blocked' | 'mention' | 'missing'

const availabilityLabels: Record<SkillAvailability, string> = {
  ready: 'Ready',
  blocked: 'Blocked',
  mention: 'Mention only',
  missing: 'Needs a skill'
}
const accordionClasses = {
  item: '!border-foreground-secondary/20 !bg-transparent',
  control: '!rounded-lg !text-foreground hover:!bg-foreground/5',
  content: '!text-foreground',
  chevron: '!text-foreground-secondary'
}

export function SkillDisclosure({
  label,
  description,
  children
}: {
  label: string
  description?: string
  children: ReactNode
}): React.JSX.Element {
  return (
    <Accordion classNames={accordionClasses}>
      <Accordion.Item value="details">
        <Accordion.Control>
          <Text size="sm" fw={600}>
            {label}
          </Text>
          {description && (
            <Text size="xs" mt={4} className="!text-foreground-secondary">
              {description}
            </Text>
          )}
        </Accordion.Control>
        <Accordion.Panel>{children}</Accordion.Panel>
      </Accordion.Item>
    </Accordion>
  )
}

function skillAvailability(entry: SkillCompatibility): SkillAvailability {
  return entry.errors.length ? 'blocked' : entry.slots.length ? 'ready' : 'mention'
}

export function SkillStatus({ status }: { status: SkillAvailability }): React.JSX.Element {
  const Icon =
    status === 'ready' ? CheckCircleIcon : status === 'mention' ? ChatCircleIcon : WarningCircleIcon
  return (
    <Badge
      variant="outline"
      leftSection={<Icon size={13} aria-hidden />}
      className={`!shrink-0 !normal-case !tracking-normal ${status === 'blocked' ? '!border-kanban-attention/40 !bg-kanban-attention/10 !text-foreground' : '!border-foreground-secondary/25 !bg-foreground/5 !text-foreground-secondary'}`}
    >
      {availabilityLabels[status]}
    </Badge>
  )
}

function SkillDiagnosticDetails({ entry }: { entry: SkillCompatibility }): React.JSX.Element {
  return (
    <Stack gap="sm">
      <Text size="sm" className="!text-foreground-secondary">
        {entry.skill.description}
      </Text>
      {entry.errors.length > 0 ? (
        <Stack gap="xs">
          <Text size="sm">
            This skill is unavailable. Resolve the requirements below before using it.
          </Text>
          {entry.errors.map((error) => (
            <Code
              key={error}
              block
              className="!whitespace-pre-wrap !break-all !bg-background-secondary !text-foreground-secondary"
            >
              {error}
            </Code>
          ))}
        </Stack>
      ) : (
        <Text size="sm">
          {entry.slots.length
            ? `Compatible steps: ${entry.slots.join(', ')}.`
            : 'Available through chat mentions. This skill does not declare a workflow step contract.'}
        </Text>
      )}
      <Text size="xs" fw={600}>
        Package location
      </Text>
      <Code
        block
        className="!whitespace-pre-wrap !break-all !bg-background-secondary !text-foreground-secondary"
      >
        {entry.skill.path}
      </Code>
    </Stack>
  )
}

function SkillDiagnosticRow({ entry }: { entry: SkillCompatibility }): React.JSX.Element {
  return (
    <Accordion.Item value={entry.skill.id}>
      <Accordion.Control>
        <Group justify="space-between" gap="sm" align="start">
          <div className="min-w-[min(100%,14rem)] flex-1">
            <Text size="sm" fw={500} lineClamp={2} title={entry.skill.name} className="break-words">
              {entry.skill.name.split(':').at(-1)}
            </Text>
            <Text size="xs" mt={4} className="!text-foreground-secondary">
              {entry.skill.name.includes(':') &&
                `${entry.skill.name.slice(0, entry.skill.name.lastIndexOf(':'))} · `}
              {entry.skill.scope} · {entry.skill.id.slice(0, 8)}
            </Text>
          </div>
          <SkillStatus status={skillAvailability(entry)} />
        </Group>
      </Accordion.Control>
      <Accordion.Panel>
        <SkillDiagnosticDetails entry={entry} />
      </Accordion.Panel>
    </Accordion.Item>
  )
}

function SkillCatalogFilters({
  catalog,
  filter,
  setFilter
}: {
  catalog: SkillCompatibility[]
  filter: SkillAvailability | 'all'
  setFilter: (filter: SkillAvailability | 'all') => void
}): React.JSX.Element {
  return (
    <Group gap={6} role="group" aria-label="Filter installed skills">
      {(['all', 'ready', 'blocked', 'mention'] as const).map((value) => (
        <Button
          key={value}
          size="compact-xs"
          variant="default"
          aria-pressed={filter === value}
          className={`!text-foreground !border-foreground-secondary/25 ${filter === value ? '!bg-foreground/15' : '!bg-transparent hover:!bg-foreground/10'}`}
          onClick={() => setFilter(value)}
        >
          {value === 'all' ? 'All' : availabilityLabels[value]} (
          {value === 'all'
            ? catalog.length
            : catalog.filter((entry) => skillAvailability(entry) === value).length}
          )
        </Button>
      ))}
    </Group>
  )
}

export function ProjectSkillCatalog({
  catalog
}: {
  catalog: SkillCompatibility[]
}): React.JSX.Element {
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<SkillAvailability | 'all'>('all')
  const matching = catalog.filter(
    (entry) =>
      (filter === 'all' || skillAvailability(entry) === filter) &&
      `${entry.skill.name} ${entry.skill.scope} ${entry.skill.path}`
        .toLowerCase()
        .includes(query.trim().toLowerCase())
  )
  return (
    <Stack gap="sm">
      <TextInput
        aria-label="Search installed skills"
        placeholder="Find a skill by name or source"
        value={query}
        leftSection={<MagnifyingGlassIcon size={16} aria-hidden />}
        onChange={(event) => setQuery(event.currentTarget.value)}
        classNames={{
          input: '!border-foreground-secondary/25 !bg-background !text-foreground',
          section: '!text-foreground-secondary'
        }}
      />
      <SkillCatalogFilters catalog={catalog} filter={filter} setFilter={setFilter} />
      <Accordion multiple classNames={accordionClasses}>
        {matching.map((entry) => (
          <SkillDiagnosticRow key={entry.skill.id} entry={entry} />
        ))}
      </Accordion>
      {!matching.length && (
        <Text size="sm" role="status" className="!text-foreground-secondary">
          No matching skills.
        </Text>
      )}
    </Stack>
  )
}
