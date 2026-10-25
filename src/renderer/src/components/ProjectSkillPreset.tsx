import { Button, Select, Stack, Text, Paper } from '@mantine/core'
import { useEffect, useState } from 'react'
import type { ConversationReply } from '../../../shared/conversations'
import {
  prescribedSteps,
  skillAdaptations,
  type PrescribedStep
} from '../../../shared/skillMethods'

type PresetReply = Extract<ConversationReply, { ok: true }>

interface PresetStepProps {
  step: PrescribedStep
  data: PresetReply
  busy: boolean
  onSelect: (skillId: string) => void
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
    label: `${skill.name} · ${skill.scope} · ${skill.path}`
  }))
  if (selected && !available)
    options.push({
      value: selected.id,
      label: `${selected.name} · ${selected.scope} · unavailable`
    })
  return (
    <>
      <Select
        label={`${step.slot} skill`}
        value={selected?.id ?? null}
        data={options}
        placeholder={`Missing ${step.skill}; choose a compatible installed skill`}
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
          Selected method is unavailable or incompatible. Review its requirements below.
        </Text>
      )}
    </>
  )
}

function PresetStep(props: PresetStepProps): React.JSX.Element {
  const { step } = props
  return (
    <Paper
      withBorder
      p="sm"
      className="!border-foreground-secondary/30 !bg-background !text-foreground"
    >
      <Stack gap="xs">
        <Text fw={600} className="capitalize">
          {step.slot}: {step.purpose}
        </Text>
        <Text size="sm">
          Inputs: {step.inputs}. Output: {step.output}.
        </Text>
        <Text size="sm">Gate: {step.gate}.</Text>
        <PresetSkillChoice {...props} />
      </Stack>
    </Paper>
  )
}

function PresetRequirements({ data }: { data: PresetReply }): React.JSX.Element {
  return (
    <>
      <Text fw={600}>Cubit adaptations</Text>
      {skillAdaptations.map((adaptation) => (
        <Text size="sm" key={adaptation}>
          {adaptation}
        </Text>
      ))}
      <Text fw={600}>Installed method requirements</Text>
      {data.compatibility?.map(({ skill, errors, slots }) => (
        <Text size="sm" key={skill.id}>
          {skill.name} · {skill.scope} · {skill.path}:{' '}
          {errors.join(' ') ||
            (slots.length
              ? `Compatible: ${slots.join(', ')}`
              : 'Direct mentions only; no declared slot contract.')}
        </Text>
      ))}
    </>
  )
}

function PresetDetails({
  data,
  busy,
  select
}: {
  data: PresetReply
  busy: boolean
  select: (slot: PrescribedStep['slot'], skillId: string) => void
}): React.JSX.Element {
  return (
    <Stack gap="sm">
      <Text size="sm">
        Matt v1 ·{' '}
        {data.presetConfigured
          ? `configuration revision ${data.preset?.revision}`
          : 'preview; choosing a skill enables this preset'}
        . Changes apply to future attempts. Planning → Implementation → Review remains fixed.
      </Text>
      {prescribedSteps.map((step) => (
        <PresetStep
          key={step.slot}
          step={step}
          data={data}
          busy={busy}
          onSelect={(id) => select(step.slot, id)}
        />
      ))}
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
  const select = async (slot: PrescribedStep['slot'], skillId: string): Promise<void> => {
    setBusy(true)
    try {
      const reply = await window.api.conversations.request({
        action: 'selectPresetSkill',
        projectId,
        slot,
        skillId,
        revision: data?.presetConfigured ? data.preset!.revision : 0
      })
      if (!reply.ok) throw new Error(reply.error)
      setData(reply)
      setError(null)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Preset could not be saved.')
    } finally {
      setBusy(false)
    }
  }
  return { data, error, busy, refresh: () => setRefresh((value) => value + 1), select }
}

export function ProjectSkillPreset({ projectId }: { projectId: string }): React.JSX.Element {
  const { data, error, busy, refresh, select } = useProjectSkillPreset(projectId)
  return (
    <Stack component="section" aria-label="Prescribed skill flow" gap="sm">
      <Text fw={600}>Prescribed skill flow</Text>
      {error && <Text role="alert">{error}</Text>}
      <Button
        disabled={busy}
        variant="default"
        className="!bg-background !text-foreground !border-foreground-secondary/40 hover:!bg-foreground/10"
        onClick={refresh}
      >
        Refresh installed skills
      </Button>
      {data ? (
        <PresetDetails data={data} busy={busy} select={(slot, id) => void select(slot, id)} />
      ) : (
        !error && <Text role="status">Loading preset…</Text>
      )}
    </Stack>
  )
}
