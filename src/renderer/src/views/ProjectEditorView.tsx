import { ProjectSetting } from '../components/projects/ProjectSetting'
import { GitHubIssuesProjectSettings } from '../integrations/github/GitHubIssuesProjectSettings'
import { ProjectStandardsInput } from '../components/projects/ProjectStandardsInput'
import { WorkItemNameInput } from '../components/workItems/WorkItemNameInput'
import { ProjectSkillPreset } from '../components/projects/ProjectSkillPreset'
import { FieldHeader } from '../components/FieldHeader'
import { usePlaceTarget } from '../components/navigation/usePlaceTarget'
import { CollapsibleCard } from '../components/CollapsibleCard'
import { useId, useState, type ReactNode } from 'react'
import { GitHubProjectSettings } from '../integrations/github/GitHubProjectSettings'
import { ClickUpProjectSettings } from '../integrations/clickup/ClickUpProjectSettings'
import { Divider, Group, Stack, Textarea, UnstyledButton } from '@mantine/core'
import { DeleteConfirmationControl } from '../components/DeleteConfirmationControl'
import { ProjectChecksInput } from '../components/projects/ProjectChecksInput'
import { ProjectDelivery } from '../components/projects/ProjectDelivery'
import { ProjectColorInput } from '../components/projects/ProjectColorInput'
import { RichTextEditor } from '../components/richTextEditor/RichTextEditor'
import type { Project } from '../../../shared/projects'
import { saveOnBlur } from '../components/workbench/autosave'
import { projectStore } from '../components/workbench/entityStores'
import { useEntity } from '../components/workbench/useEntityStore'
import { useSettings } from '../components/workbench/useSettings'
import { SavedRecordComparison } from '../components/SavedRecordComparison'
import { SaveStatus } from '../components/SaveStatus'
import { UnsavedSections } from '../components/UnsavedSections'
import {
  changedFields,
  pick,
  projectDraft,
  projectFieldDefinitions,
  projectSections,
  type ProjectDraft,
  type ProjectField,
  type ProjectSectionKey
} from '../components/projects/projectDraft'
import { useProjectEditor, type ProjectEditor } from '../components/projects/useProjectEditor'
import type { EditProject, ProjectSection } from '../components/projects/useProjectSection'

interface ProjectEditorViewProps {
  project: Project
  onBack: (permanent?: boolean) => void
  onDelete: () => Promise<void>
  onEdit: EditProject
}

function SectionStatus({ section }: { section: ProjectSection }): React.JSX.Element {
  return (
    <SaveStatus
      state={section.state}
      effect={section.effect}
      reasonId={section.reasonId}
      onRetry={() => void section.save()}
    />
  )
}

function ProjectEditorSection({
  section,
  children
}: {
  section: ProjectSection
  children: ReactNode
}): React.JSX.Element {
  return (
    <Stack id={section.id} gap="xs" onBlur={saveOnBlur(section.save)}>
      {children}
    </Stack>
  )
}

function ProjectIdentityFields({
  section,
  draft
}: {
  section: ProjectSection
  draft: ProjectDraft
}): React.JSX.Element {
  const invalid = section.state?.status === 'notSaved' && section.state.invalidInput
  return (
    <Group id={section.id} wrap="nowrap" align="start">
      <div className="min-w-0 flex-1">
        <WorkItemNameInput
          placeholder="Project name"
          value={draft.name}
          problemId={invalid ? section.reasonId : undefined}
          onChange={(name) => section.update({ name })}
          onBlur={saveOnBlur(section.save)}
        />
      </div>
      <ProjectColorInput
        color={draft.color}
        onChange={(color) => {
          section.update({ color })
          void section.save()
        }}
      />
    </Group>
  )
}

function ProjectNamingInstructions({
  editor,
  field,
  description
}: {
  editor: ProjectEditor
  field: 'commitInstructions' | 'branchInstructions'
  description: string
}): React.JSX.Element {
  const id = useId()
  const section = editor.sections[field]
  const value = editor.draft[field]
  return (
    <ProjectEditorSection section={section}>
      <FieldHeader
        label={section.title}
        id={id}
        description={description}
        resetDisabled={!value}
        onReset={() => {
          section.update({ [field]: '' })
          void section.save()
        }}
      >
        <SectionStatus section={section} />
      </FieldHeader>
      <Textarea
        id={id}
        aria-label={section.title}
        value={value}
        autosize
        minRows={3}
        maxRows={10}
        maxLength={100_000}
        onChange={(event) => section.update({ [field]: event.currentTarget.value })}
        classNames={{
          input: '!bg-background !text-foreground !border-foreground-secondary/40',
          label: '!text-foreground',
          description: '!text-foreground-secondary'
        }}
      />
    </ProjectEditorSection>
  )
}

function ProjectGeneralFields({ editor }: { editor: ProjectEditor }): React.JSX.Element {
  const { reply } = useSettings()
  const { general } = editor.sections
  return (
    <CollapsibleCard title={general.title} status={<SectionStatus section={general} />} defaultOpen>
      <ProjectIdentityFields section={general} draft={editor.draft} />
      <Stack gap="xs" onBlur={saveOnBlur(general.save)}>
        <RichTextEditor
          description={editor.draft.description}
          onDescriptionChange={(description) => general.update({ description })}
          hideLabel
          inline
          hideToolbar={!reply.settings['workItem.richTextControls']}
        />
      </Stack>
    </CollapsibleCard>
  )
}

function ProjectStandardsSection({ editor }: { editor: ProjectEditor }): React.JSX.Element {
  const { standards } = editor.sections
  return (
    <div id={standards.id}>
      <ProjectStandardsInput
        title={standards.title}
        status={<SectionStatus section={standards} />}
        files={editor.draft.standardsFiles}
        onChange={(standardsFiles) => {
          standards.update({ standardsFiles })
          void standards.save()
        }}
      />
    </div>
  )
}

function ProjectChecksSection({ editor }: { editor: ProjectEditor }): React.JSX.Element {
  const { checks } = editor.sections
  return (
    <ProjectEditorSection section={checks}>
      <ProjectChecksInput
        title={checks.title}
        status={<SectionStatus section={checks} />}
        checks={editor.draft.checks}
        onChange={(edited) => {
          checks.update({ checks: edited })
          void checks.save()
        }}
      />
    </ProjectEditorSection>
  )
}

function ProjectAgentInstructions({ editor }: { editor: ProjectEditor }): React.JSX.Element {
  const { commitInstructions, branchInstructions, standards, checks } = editor.sections
  const unsaved = [commitInstructions, branchInstructions, standards, checks].flatMap(
    ({ title, state }) => (state?.status === 'notSaved' ? [`${title}: ${state.reason}`] : [])
  )
  // Edits that the tab restored must be reachable from the list of unsaved sections.
  const [defaultOpen] = useState(unsaved.length > 0)
  return (
    <CollapsibleCard
      title="Agent instructions"
      defaultOpen={defaultOpen}
      status={
        unsaved.length > 0 && (
          // The open card shows the state beside each section.
          <span className="contents group-open:hidden">
            <SaveStatus
              state={{
                status: 'notSaved',
                reason: unsaved.join(' '),
                invalidInput: false
              }}
            />
          </span>
        )
      }
    >
      <ProjectNamingInstructions
        editor={editor}
        field="commitInstructions"
        description="Overrides the repository's commit message format instructions. Leave empty to use the repository instructions."
      />
      <ProjectNamingInstructions
        editor={editor}
        field="branchInstructions"
        description="Overrides the repository's branch naming instructions. Leave empty to use the repository instructions."
      />
      <ProjectStandardsSection editor={editor} />
      <ProjectChecksSection editor={editor} />
    </CollapsibleCard>
  )
}

/**
 * Compares the draft with a version saved elsewhere, and follows that version while it is open.
 * Sections that wait for a comparison get it one after another.
 */
function ProjectComparison({
  project,
  editor
}: {
  project: Project
  editor: ProjectEditor
}): React.JSX.Element | null {
  const saved = useEntity(projectStore, project.id) ?? project
  const values = projectDraft(saved)
  const key = (Object.keys(projectSections) as ProjectSectionKey[]).find(
    (section) => editor.sections[section].comparison.mine
  )
  if (!key) return null
  const fields: ProjectField[] = projectSections[key].fields
  return (
    <SavedRecordComparison
      key={key}
      comparison={editor.sections[key].comparison}
      name={saved.name}
      saved={(field) => values[field as keyof ProjectDraft]}
      definitions={projectFieldDefinitions}
      drafted={Object.fromEntries(
        changedFields(values, pick(editor.draft, fields)).map((field) => [
          field,
          editor.draft[field]
        ])
      )}
    />
  )
}

export default function ProjectEditorView({
  project,
  onBack,
  onDelete,
  onEdit
}: ProjectEditorViewProps): React.JSX.Element {
  const editor = useProjectEditor(project, onEdit)
  const githubTarget = usePlaceTarget<HTMLElement>({
    kind: 'projectSettings',
    projectId: project.id
  })
  return (
    <main className="mx-auto w-full max-w-7xl p-4">
      <Stack component="section" aria-label="Project details" gap="lg">
        <Group justify="space-between" gap="xs">
          <UnstyledButton
            className="min-w-0 break-words text-left text-sm !text-foreground-secondary hover:underline"
            onClick={() => onBack(false)}
            onDoubleClick={() => onBack(true)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault()
                onBack(true)
              }
            }}
          >
            {project.name}
          </UnstyledButton>
          <UnsavedSections sections={Object.values(editor.sections)} />
        </Group>
        <ProjectGeneralFields editor={editor} />
        <ProjectAgentInstructions editor={editor} />
        <CollapsibleCard title="Skills">
          <ProjectSkillPreset key={`preset-${project.id}`} projectId={project.id} />
        </CollapsibleCard>
        <CollapsibleCard title="Delivery and GitHub" summaryRef={githubTarget}>
          <ProjectDelivery key={`delivery-${project.id}`} project={project} onEdit={onEdit} />
          <Divider className="!border-foreground-secondary/20" />
          <ProjectSetting
            key={`summary-${project.id}`}
            project={project}
            settingKey="git.pullRequestSummaryTarget"
          />
          <Divider className="!border-foreground-secondary/20" />
          <GitHubProjectSettings key={project.id} projectId={project.id} showAccount={false} />
        </CollapsibleCard>
        <CollapsibleCard title="ClickUp">
          <ClickUpProjectSettings projectId={project.id} />
        </CollapsibleCard>
        <CollapsibleCard title="GitHub Issues">
          <GitHubIssuesProjectSettings projectId={project.id} />
        </CollapsibleCard>
        <ProjectComparison project={project} editor={editor} />
        <Divider className="!border-foreground-secondary/20" />
        <DeleteConfirmationControl
          modal
          confirmationText="Delete this project permanently? This will also discard all associated work items and runs."
          label="Delete Project"
          onDelete={onDelete}
        />
      </Stack>
    </main>
  )
}
