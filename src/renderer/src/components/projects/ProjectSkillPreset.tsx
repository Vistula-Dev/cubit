import { Badge, Button, Group, Select, Stack, Text, Paper } from '@mantine/core'
import { ArrowClockwiseIcon, LockSimpleIcon } from '@phosphor-icons/react'
import { ProjectSkillCatalog, SkillDisclosure, SkillStatus } from './ProjectSkillCatalog'
import { useEffect, useState } from 'react'
import type { ConversationReply, ConversationRequest } from '../../../../shared/conversations'
import {
  presetSteps,
  skillPresetNameSchema,
  skillAdaptations,
  type SkillPresetName,
  type PrescribedStep
} from '../../../../shared/skillMethods'

type PresetReply = Extract<ConversationReply<'readPreset'>, { ok: true }>

interface PresetStepProps {
  step: PrescribedStep
  data: PresetReply
  busy: boolean
  onSelect: (skillId: string) => void
  index: number
}

function PresetSkillChoice({ step, data, busy, onSelect }: PresetStepProps): React.JSX.Element {
  const selected = data.preset?.selections[step.slot]
  const compatible =
    data.compatibility?.filter(
      ({ slots, errors }) => slots.includes(step.slot) && !errors.length
    ) ?? []
  const available = compatible.some(({ skill }) => skill.id === selected?.id)
  const options = compatible.map(({ skill }) => ({
    value: skill.id,
    label: `${skill.name} · ${skill.scope} · ${skill.id.slice(0, 8)}`
  }))
  if (selected && !available)
    options.push({
      value: selected.id,
      label: `${selected.name} · ${selected.scope} · unavailable`
    })
  return (
    <>
      <Select
        aria-label={`${step.slot} skill`}
        value={selected?.id ?? null}
        data={options}
        placeholder={
          compatible.length ? 'Choose an installed skill' : 'No compatible skill installed'
        }
        disabled={busy || !compatible.length}
        searchable
        allowDeselect={false}
        onChange={(value) => {
          if (value) onSelect(value)
        }}
        classNames={{
          input: '!bg-background !text-foreground !border-foreground-secondary/40',
          label: '!text-foreground',
          dropdown: '!bg-background !text-foreground',
          option: '!text-foreground hover:!bg-foreground/10 data-[checked]:!bg-foreground/20'
        }}
      />
      {selected && !available && (
        <Text role="status" size="sm">
          This selection is unavailable. Open skill diagnostics below for details.
        </Text>
      )}
    </>
  )
}

function StepField({
  label,
  children
}: {
  label: string
  children: React.ReactNode
}): React.JSX.Element {
  return (
    <div>
      <Text size="xs" className="!text-foreground-secondary">
        {label}
      </Text>
      <Text size="sm" mt={4}>
        {children}
      </Text>
    </div>
  )
}

function StepHeading({ step, data, index }: PresetStepProps): React.JSX.Element {
  const selected = data.preset?.selections[step.slot]
  const entry = data.compatibility?.find(({ skill }) =>
    selected ? skill.id === selected.id : skill.name === step.skill
  )
  const status = entry?.errors.length
    ? 'blocked'
    : selected && entry?.slots.includes(step.slot)
      ? 'ready'
      : 'missing'
  return (
    <Group justify="space-between" gap="xs">
      <Group gap="xs">
        <span className="flex size-7 items-center justify-center rounded-full bg-foreground/10 text-xs text-foreground-secondary">
          {index + 1}
        </span>
        <Text size="sm" fw={600} className="capitalize">
          {step.slot}
        </Text>
      </Group>
      <SkillStatus status={status} />
    </Group>
  )
}

function PresetStep(props: PresetStepProps): React.JSX.Element {
  const { step } = props
  return (
    <Paper
      component="article"
      aria-label={`${step.slot} step`}
      withBorder
      p="md"
      className="!flex !min-w-0 !flex-col !gap-4 !rounded-xl !border-foreground-secondary/20 !bg-background !text-foreground"
    >
      <StepHeading {...props} />
      <Text size="sm" className="!text-foreground-secondary">
        {step.purpose}
      </Text>
      <div className="mt-auto">
        <Text size="xs" mb={6} fw={600}>
          Selected skill
        </Text>
        <PresetSkillChoice {...props} />
      </div>
      <StepField label="Result">{step.output}</StepField>
      <SkillDisclosure label="Inputs & approval">
        <Stack gap="sm">
          <StepField label="Preset default">{step.skill}</StepField>
          <StepField label="Inputs">{step.inputs}</StepField>
          <StepField label="Human gate">{step.gate}</StepField>
        </Stack>
      </SkillDisclosure>
    </Paper>
  )
}

function PresetRequirements({ data }: { data: PresetReply }): React.JSX.Element {
  const catalog = data.compatibility ?? []
  const ready = catalog.filter(({ slots, errors }) => slots.length && !errors.length).length
  const blocked = catalog.filter(({ errors }) => errors.length).length
  return (
    <Stack gap="xs">
      <SkillDisclosure
        label="Installed skill diagnostics"
        description={`${catalog.length} installed · ${ready} ready · ${blocked} blocked. Expand to search and inspect requirements.`}
      >
        <ProjectSkillCatalog catalog={catalog} />
      </SkillDisclosure>
      <SkillDisclosure
        label="Cubit adaptations"
        description="Safety, approvals, and how skills run inside Cubit"
      >
        <ul className="m-0 list-disc space-y-3 pl-5 text-sm text-foreground-secondary">
          {skillAdaptations.map((adaptation) => (
            <li key={adaptation}>{adaptation}</li>
          ))}
        </ul>
      </SkillDisclosure>
    </Stack>
  )
}

function PresetSummary({ data }: { data: PresetReply }): React.JSX.Element {
  return (
    <>
      <Group gap="xs">
        <Badge
          className="!border-foreground-secondary/20 !bg-foreground/10 !text-foreground !normal-case"
          variant="outline"
        >
          {data.preset?.name} v1
        </Badge>
        <Text size="xs" className="!text-foreground-secondary">
          {data.presetConfigured
            ? `Revision ${data.preset?.revision}`
            : 'Preview · choose a preset or skill to enable'}
        </Text>
      </Group>
      <Text size="sm" className="!text-foreground-secondary">
        Choose a skill for each step. Changes apply to future attempts.
      </Text>
      <Group gap={6} wrap="nowrap" className="!text-foreground-secondary">
        <LockSimpleIcon size={14} className="shrink-0" aria-hidden />
        <Text size="xs">Planning → Implementation → Review remains fixed.</Text>
      </Group>
    </>
  )
}

function PresetSelector({
  name,
  busy,
  select
}: {
  name: SkillPresetName
  busy: boolean
  select: (name: SkillPresetName) => void
}): React.JSX.Element {
  return (
    <Select
      label="Workflow preset"
      description="Choosing a preset replaces the defaults for future attempts."
      value={name}
      data={skillPresetNameSchema.options}
      disabled={busy}
      allowDeselect={false}
      onOptionSubmit={(value) => select(skillPresetNameSchema.parse(value))}
      classNames={{
        input: '!bg-background !text-foreground !border-foreground-secondary/40',
        label: '!text-foreground',
        description: '!text-foreground-secondary',
        dropdown: '!bg-background !text-foreground',
        option: '!text-foreground hover:!bg-foreground/10 data-[checked]:!bg-foreground/20'
      }}
    />
  )
}

function PresetDetails({
  data,
  busy,
  select,
  choosePreset
}: {
  data: PresetReply
  busy: boolean
  select: (slot: PrescribedStep['slot'], skillId: string) => void
  choosePreset: (name: SkillPresetName) => void
}): React.JSX.Element {
  return (
    <Stack gap="md">
      <PresetSelector name={data.preset?.name ?? 'Matt'} busy={busy} select={choosePreset} />
      <PresetSummary data={data} />
      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,20rem),1fr))] gap-3">
        {presetSteps(data.preset?.name ?? 'Matt').map((step, index) => (
          <PresetStep
            key={step.slot}
            index={index}
            step={step}
            data={data}
            busy={busy}
            onSelect={(id) => select(step.slot, id)}
          />
        ))}
      </div>
      <PresetRequirements data={data} />
    </Stack>
  )
}

interface ProjectPresetEditor {
  data: PresetReply | null
  error: string | null
  busy: boolean
  refresh: () => void
  select: (slot: PrescribedStep['slot'], skillId: string) => Promise<void>
  choosePreset: (name: SkillPresetName) => Promise<void>
}

function useProjectSkillPreset(projectId: string): ProjectPresetEditor {
  const [data, setData] = useState<PresetReply | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [refresh, setRefresh] = useState(0)
  useEffect(() => {
    let cancelled = false
    void window.api.conversations
      .request({ action: 'readPreset', projectId })
      .then((reply) => {
        if (cancelled) return
        if (reply.ok) {
          setData(reply)
          setError(null)
        } else setError(reply.error)
      })
      .catch(() => {
        if (!cancelled) setError('Preset could not be loaded.')
      })
    return () => {
      cancelled = true
    }
  }, [projectId, refresh])
  const save = async (
    change:
      | { action: 'selectPresetSkill'; slot: PrescribedStep['slot']; skillId: string }
      | { action: 'selectPreset'; name: SkillPresetName }
  ): Promise<void> => {
    setBusy(true)
    try {
      const reply = await window.api.conversations.request({
        ...change,
        projectId,
        revision: data?.presetConfigured ? data.preset.revision : 0
      } satisfies ConversationRequest)
      if (!reply.ok) throw new Error(reply.error)
      setData(reply)
      setError(null)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Preset could not be saved.')
    } finally {
      setBusy(false)
    }
  }
  return {
    data,
    error,
    busy,
    refresh: () => setRefresh((value) => value + 1),
    select: (slot, skillId) => save({ action: 'selectPresetSkill', slot, skillId }),
    choosePreset: (name) => save({ action: 'selectPreset', name })
  }
}

export function ProjectSkillPreset({ projectId }: { projectId: string }): React.JSX.Element {
  const { data, error, busy, refresh, select, choosePreset } = useProjectSkillPreset(projectId)
  return (
    <Stack component="section" aria-label="Prescribed skill flow" gap="sm">
      <Group justify="space-between" align="center">
        <div>
          <Text fw={600}>Prescribed skill flow</Text>
          <Text size="xs" mt={4} className="!text-foreground-secondary">
            Your development method, step by step
          </Text>
        </div>
        <Button
          disabled={busy}
          variant="default"
          className="!bg-background !text-foreground !border-foreground-secondary/40 hover:!bg-foreground/10"
          onClick={refresh}
          size="xs"
          aria-label="Refresh installed skills"
          leftSection={<ArrowClockwiseIcon size={14} aria-hidden />}
        >
          Refresh
        </Button>
      </Group>
      {error && <Text role="alert">{error}</Text>}
      {data ? (
        <PresetDetails
          data={data}
          busy={busy}
          select={(slot, id) => void select(slot, id)}
          choosePreset={(name) => void choosePreset(name)}
        />
      ) : (
        !error && <Text role="status">Loading preset…</Text>
      )}
    </Stack>
  )
}
