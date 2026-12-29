import { Button, Group, Modal, Select, Stack, Text, Textarea, TextInput } from '@mantine/core'
import { PlusIcon } from '@phosphor-icons/react'
import { useEffect, useRef, useState, type RefObject } from 'react'
import { ideaObjectiveMaxLength } from '../../../../../shared/ideas/ideaEvidence'
import { ideaTitleMaxLength } from '../../../../../shared/ideas/ideas'
import type { Project } from '../../../../../shared/projects'
import { unavailableMessage } from '../../../utils/useTrackedRequest'
import { buttonClass, inputClasses, secondaryClass } from '../../controlClasses'

export type CaptureSaveMode = 'save' | 'discuss'

export interface CaptureIdeaDraft {
  ideaId: string
  description: string
  title: string
  titleVisible: boolean
  projectId: string | null
}

interface ValidationError {
  field: 'description' | 'title'
  message: string
}

interface SubmissionError {
  kind: 'project' | 'storage'
  message: string
  mode: CaptureSaveMode
}

export interface CaptureIdeaDialogProps {
  opened: boolean
  draft: CaptureIdeaDraft
  projects: Project[]
  onDraftChange: (patch: Partial<CaptureIdeaDraft>) => void
  onClose: () => void
  onSaved: (ideaId: string, mode: CaptureSaveMode) => void
}

const fieldInputClasses = {
  ...inputClasses,
  error: '!text-danger'
}

function validateInput(description: string, title: string): ValidationError | null {
  const objective = description.trim()
  if (!objective) return { field: 'description', message: 'Describe your idea before saving.' }
  if (objective.length > ideaObjectiveMaxLength)
    return { field: 'description', message: 'Keep the idea within 100,000 characters.' }
  if (title.trim().length > ideaTitleMaxLength)
    return { field: 'title', message: 'Keep the title within 200 characters.' }
  return null
}

function DescriptionField({
  inputRef,
  defaultValue,
  error,
  onChange
}: {
  inputRef: RefObject<HTMLTextAreaElement | null>
  defaultValue: string
  error?: string
  onChange: (value: string) => void
}): React.JSX.Element {
  return (
    <Textarea
      ref={inputRef}
      classNames={fieldInputClasses}
      label="What’s your idea?"
      placeholder="Describe a problem, feature, question or anything you’d like to explore."
      required
      maxLength={ideaObjectiveMaxLength}
      autosize
      minRows={4}
      maxRows={10}
      data-autofocus
      defaultValue={defaultValue}
      error={error}
      onChange={(event) => onChange(event.currentTarget.value)}
    />
  )
}

function OptionalTitleField({
  visible,
  inputRef,
  defaultValue,
  error,
  disabled,
  onReveal,
  onChange
}: {
  visible: boolean
  inputRef: RefObject<HTMLInputElement | null>
  defaultValue: string
  error?: string
  disabled: boolean
  onReveal: () => void
  onChange: (value: string) => void
}): React.JSX.Element {
  if (!visible)
    return (
      <div>
        <Button
          type="button"
          variant="subtle"
          size="compact-sm"
          disabled={disabled}
          className="!text-foreground hover:!bg-background-secondary disabled:!opacity-50"
          leftSection={<PlusIcon aria-hidden size={14} />}
          onClick={onReveal}
        >
          Add a title
        </Button>
      </div>
    )
  return (
    <TextInput
      ref={inputRef}
      classNames={fieldInputClasses}
      label="Title"
      placeholder="Optional — derived from your idea if left blank"
      maxLength={ideaTitleMaxLength}
      defaultValue={defaultValue}
      error={error}
      onChange={(event) => onChange(event.currentTarget.value)}
    />
  )
}

function ProjectRecoveryActions({
  disabled,
  onChooseAnother,
  onSavePersonal
}: {
  disabled: boolean
  onChooseAnother?: () => void
  onSavePersonal: () => void
}): React.JSX.Element {
  return (
    <Group gap="xs" role="group" aria-label="Project recovery">
      <Button
        type="button"
        size="compact-sm"
        className={secondaryClass}
        disabled={disabled || !onChooseAnother}
        onClick={onChooseAnother}
      >
        Choose another Project
      </Button>
      <Button
        type="button"
        size="compact-sm"
        className={secondaryClass}
        disabled={disabled}
        onClick={onSavePersonal}
      >
        Save as Personal
      </Button>
    </Group>
  )
}

function EmptyProjectField({
  error,
  disabled,
  onSavePersonal
}: {
  error: string | null
  disabled: boolean
  onSavePersonal: () => void
}): React.JSX.Element {
  return (
    <Stack gap="xs">
      <Text size="sm" className="!text-foreground-secondary">
        Personal — no Project attached. You can attach or create a Project later.
      </Text>
      {error && (
        <>
          <Text role="alert" size="sm" className="!text-danger">
            {error}
          </Text>
          <ProjectRecoveryActions disabled={disabled} onSavePersonal={onSavePersonal} />
        </>
      )}
    </Stack>
  )
}

interface ProjectFieldProps {
  projects: Project[]
  projectId: string | null
  inputRef: RefObject<HTMLInputElement | null>
  dropdownOpen: boolean
  error: string | null
  disabled: boolean
  onDropdownChange: (opened: boolean) => void
  onChange: (projectId: string | null) => void
  onChooseAnother: () => void
  onSavePersonal: () => void
}

function ProjectField({
  projects,
  projectId,
  inputRef,
  dropdownOpen,
  error,
  disabled,
  onDropdownChange,
  onChange,
  onChooseAnother,
  onSavePersonal
}: ProjectFieldProps): React.JSX.Element {
  if (!projects.length)
    return <EmptyProjectField error={error} disabled={disabled} onSavePersonal={onSavePersonal} />
  return (
    <Stack gap="xs">
      <Select
        ref={inputRef}
        classNames={fieldInputClasses}
        label="Project"
        placeholder="Personal — no Project attached"
        clearable
        dropdownOpened={dropdownOpen}
        onDropdownOpen={() => onDropdownChange(true)}
        onDropdownClose={() => onDropdownChange(false)}
        data={projects.map((project) => ({ value: project.id, label: project.name }))}
        value={projectId}
        error={error ?? undefined}
        onChange={onChange}
      />
      {error && (
        <ProjectRecoveryActions
          disabled={disabled}
          onChooseAnother={onChooseAnother}
          onSavePersonal={onSavePersonal}
        />
      )}
    </Stack>
  )
}

function CaptureActions({
  savingMode,
  retryMode,
  onDiscuss,
  onRetry
}: {
  savingMode: CaptureSaveMode | null
  retryMode: CaptureSaveMode | null
  onDiscuss: () => void
  onRetry: (mode: CaptureSaveMode) => void
}): React.JSX.Element {
  const saving = savingMode !== null
  return (
    <Group justify="flex-end" gap="xs" wrap="wrap">
      {retryMode && (
        <Button
          type="button"
          className={secondaryClass}
          disabled={saving}
          onClick={() => onRetry(retryMode)}
        >
          Retry
        </Button>
      )}
      <Button
        type="button"
        className={secondaryClass}
        disabled={saving}
        loading={savingMode === 'discuss'}
        loaderProps={{ color: 'var(--color-foreground)' }}
        onClick={onDiscuss}
      >
        Save & discuss
      </Button>
      <Button
        type="submit"
        className={buttonClass}
        disabled={saving}
        loading={savingMode === 'save'}
        loaderProps={{ color: 'var(--color-background)' }}
      >
        Save Idea
      </Button>
    </Group>
  )
}

interface CaptureIdeaFormState {
  descriptionRef: RefObject<HTMLTextAreaElement | null>
  titleRef: RefObject<HTMLInputElement | null>
  projectRef: RefObject<HTMLInputElement | null>
  titleVisible: boolean
  projectId: string | null
  validation: ValidationError | null
  submissionError: SubmissionError | null
  projectDropdownOpen: boolean
  setProjectDropdownOpen: (opened: boolean) => void
  saving: boolean
  submit: (mode: CaptureSaveMode, projectOverride?: string | null) => Promise<void>
  onDescriptionChange: (description: string) => void
  onRevealTitle: () => void
  onTitleChange: (title: string) => void
  onProjectChange: (projectId: string | null) => void
  onChooseAnotherProject: () => void
  onSavePersonal: () => void
}

function useCaptureIdeaForm({
  opened,
  draft,
  savingMode,
  setSavingMode,
  onDraftChange,
  onSaved
}: Omit<CaptureIdeaDialogProps, 'onClose' | 'projects'> & {
  savingMode: CaptureSaveMode | null
  setSavingMode: (mode: CaptureSaveMode | null) => void
}): CaptureIdeaFormState {
  const descriptionRef = useRef<HTMLTextAreaElement>(null)
  const titleRef = useRef<HTMLInputElement>(null)
  const projectRef = useRef<HTMLInputElement>(null)
  const textRef = useRef({ description: draft.description, title: draft.title })
  const [titleVisible, setTitleVisible] = useState(draft.titleVisible)
  const [projectId, setProjectId] = useState<string | null>(draft.projectId)
  const [validation, setValidation] = useState<ValidationError | null>(null)
  const [submissionError, setSubmissionError] = useState<SubmissionError | null>(null)
  const [projectDropdownOpen, setProjectDropdownOpen] = useState(false)
  const saving = savingMode !== null

  useEffect(() => {
    if (!opened) return
    const frame = requestAnimationFrame(() => {
      const input = descriptionRef.current
      if (!input) return
      input.focus()
      const end = input.value.length
      input.setSelectionRange(end, end)
    })
    return () => cancelAnimationFrame(frame)
  }, [opened])

  const submit = async (mode: CaptureSaveMode, projectOverride?: string | null): Promise<void> => {
    if (saving) return
    const { description, title } = textRef.current
    const issue = validateInput(description, title)
    if (issue) {
      setValidation(issue)
      if (issue.field === 'description') descriptionRef.current?.focus()
      else titleRef.current?.focus()
      return
    }
    const targetProject = projectOverride !== undefined ? projectOverride : projectId
    setValidation(null)
    setSubmissionError(null)
    setSavingMode(mode)
    const reply = await window.api.ideas
      .request({
        action: 'create',
        id: draft.ideaId,
        objective: description,
        ...(title.trim() ? { title } : {}),
        ...(targetProject ? { projectId: targetProject } : {})
      })
      .catch(() => ({ ok: false as const, error: unavailableMessage }))
    setSavingMode(null)
    if (reply.ok) {
      onSaved(reply.ideaId, mode)
      return
    }
    if ('projectUnavailable' in reply && reply.projectUnavailable) {
      setSubmissionError({ kind: 'project', message: reply.error, mode })
      requestAnimationFrame(() => projectRef.current?.focus())
      return
    }
    setSubmissionError({ kind: 'storage', message: reply.error, mode })
  }

  return {
    descriptionRef,
    titleRef,
    projectRef,
    titleVisible,
    projectId,
    validation,
    submissionError,
    projectDropdownOpen,
    setProjectDropdownOpen,
    saving,
    submit,
    onDescriptionChange: (description) => {
      textRef.current.description = description
      onDraftChange({ description })
      if (validation?.field === 'description') setValidation(null)
    },
    onRevealTitle: () => {
      setTitleVisible(true)
      onDraftChange({ titleVisible: true })
      requestAnimationFrame(() => titleRef.current?.focus())
    },
    onTitleChange: (title) => {
      textRef.current.title = title
      onDraftChange({ title })
      if (validation?.field === 'title') setValidation(null)
    },
    onProjectChange: (nextProjectId) => {
      setProjectId(nextProjectId)
      onDraftChange({ projectId: nextProjectId })
      if (submissionError?.kind === 'project') setSubmissionError(null)
    },
    onChooseAnotherProject: () => {
      projectRef.current?.focus()
      setProjectDropdownOpen(true)
    },
    onSavePersonal: () => {
      const mode = submissionError?.mode ?? 'save'
      setProjectId(null)
      onDraftChange({ projectId: null })
      void submit(mode, null)
    }
  }
}

function CaptureIdeaFields({
  draft,
  projects,
  descriptionRef,
  titleRef,
  projectRef,
  form
}: {
  draft: CaptureIdeaDraft
  projects: Project[]
  descriptionRef: RefObject<HTMLTextAreaElement | null>
  titleRef: RefObject<HTMLInputElement | null>
  projectRef: RefObject<HTMLInputElement | null>
  form: Omit<CaptureIdeaFormState, 'descriptionRef' | 'titleRef' | 'projectRef'>
}): React.JSX.Element {
  return (
    <>
      <DescriptionField
        inputRef={descriptionRef}
        defaultValue={draft.description}
        error={form.validation?.field === 'description' ? form.validation.message : undefined}
        onChange={form.onDescriptionChange}
      />
      <OptionalTitleField
        visible={form.titleVisible}
        inputRef={titleRef}
        defaultValue={draft.title}
        error={form.validation?.field === 'title' ? form.validation.message : undefined}
        disabled={form.saving}
        onReveal={form.onRevealTitle}
        onChange={form.onTitleChange}
      />
      <ProjectField
        projects={projects}
        projectId={form.projectId}
        inputRef={projectRef}
        dropdownOpen={form.projectDropdownOpen}
        error={form.submissionError?.kind === 'project' ? form.submissionError.message : null}
        disabled={form.saving}
        onDropdownChange={form.setProjectDropdownOpen}
        onChange={form.onProjectChange}
        onChooseAnother={form.onChooseAnotherProject}
        onSavePersonal={form.onSavePersonal}
      />
    </>
  )
}

function CaptureIdeaForm(
  props: Omit<CaptureIdeaDialogProps, 'onClose'> & {
    savingMode: CaptureSaveMode | null
    setSavingMode: (mode: CaptureSaveMode | null) => void
  }
): React.JSX.Element {
  const { descriptionRef, titleRef, projectRef, ...form } = useCaptureIdeaForm(props)
  return (
    <form
      noValidate
      data-capture-idea-dialog
      onSubmit={(event) => {
        event.preventDefault()
        void form.submit('save')
      }}
    >
      <fieldset disabled={form.saving} className="m-0 min-w-0 border-0 p-0">
        <Stack gap="sm">
          <CaptureIdeaFields
            draft={props.draft}
            projects={props.projects}
            descriptionRef={descriptionRef}
            titleRef={titleRef}
            projectRef={projectRef}
            form={form}
          />
          {form.submissionError?.kind === 'storage' && (
            <Text role="alert" size="sm" className="!text-danger">
              {form.submissionError.message}
            </Text>
          )}
          <CaptureActions
            savingMode={props.savingMode}
            retryMode={form.submissionError?.kind === 'storage' ? form.submissionError.mode : null}
            onDiscuss={() => void form.submit('discuss')}
            onRetry={(mode) => void form.submit(mode)}
          />
        </Stack>
      </fieldset>
    </form>
  )
}

export function CaptureIdeaDialog(props: CaptureIdeaDialogProps): React.JSX.Element {
  const [savingMode, setSavingMode] = useState<CaptureSaveMode | null>(null)
  const saving = savingMode !== null
  return (
    <Modal
      opened={props.opened}
      onClose={() => {
        if (!saving) props.onClose()
      }}
      title="New Idea"
      size="md"
      centered
      returnFocus={false}
      closeOnClickOutside={!saving}
      closeOnEscape={!saving}
      withCloseButton={!saving}
      removeScrollProps={{ removeScrollBar: false }}
      classNames={{
        content: '!bg-background !text-foreground',
        header: '!bg-background !text-foreground',
        close: 'sidebar-button'
      }}
    >
      <CaptureIdeaForm
        opened={props.opened}
        draft={props.draft}
        projects={props.projects}
        savingMode={savingMode}
        setSavingMode={setSavingMode}
        onDraftChange={props.onDraftChange}
        onSaved={props.onSaved}
      />
    </Modal>
  )
}
