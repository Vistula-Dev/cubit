import { ProjectSetting } from '../components/projects/ProjectSetting'
import { GitHubIssuesProjectSettings } from '../integrations/github/GitHubIssuesProjectSettings'
import { ProjectStandardsInput } from '../components/projects/ProjectStandardsInput'
import { WorkItemNameInput } from '../components/workItems/WorkItemNameInput'
import { ProjectSkillPreset } from '../components/projects/ProjectSkillPreset'
import { FieldHeader } from '../components/FieldHeader'
import { usePlaceTarget } from '../components/navigation/usePlaceTarget'
import { CollapsibleCard } from '../components/CollapsibleCard'
import { useId, type ReactNode } from 'react'
import { GitHubProjectSettings } from '../integrations/github/GitHubProjectSettings'
import { ClickUpProjectSettings } from '../integrations/clickup/ClickUpProjectSettings'
import { Divider, Group, Stack, Text, Textarea, UnstyledButton } from '@mantine/core'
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
import {
  changedFields,
  projectDraft,
  projectFieldDefinitions,
  useProjectEditor,
  type EditProject,
  type ProjectDraft,
  type ProjectEditor
} from '../components/projects/useProjectEditor'

interface ProjectEditorViewProps {
  project: Project
  onBack: (permanent?: boolean) => void
  onDelete: () => Promise<void>
  onEdit: EditProject
}

function ProjectEditorSection({
  editor,
  children
}: {
  editor: ProjectEditor
  children: ReactNode
}): React.JSX.Element {
  return (
    <Stack gap="xs" onBlur={saveOnBlur(editor.save)}>
      {children}
    </Stack>
  )
}

function ProjectIdentityFields({ editor }: { editor: ProjectEditor }): React.JSX.Element {
  return (
    <Group wrap="nowrap" align="start">
      <div className="min-w-0 flex-1">
        <WorkItemNameInput
          placeholder="Project name"
          value={editor.draft.name}
          onChange={(name) => editor.update({ name })}
          onBlur={saveOnBlur(editor.save)}
        />
      </div>
      <ProjectColorInput
        color={editor.draft.color}
        onChange={(color) => {
          editor.update({ color })
          void editor.save()
        }}
      />
    </Group>
  )
}

function ProjectNamingInstructions({
  editor,
  field,
  label,
  description
}: {
  editor: ProjectEditor
  field: 'commitInstructions' | 'branchInstructions'
  label: string
  description: string
}): React.JSX.Element {
  const id = useId()
  return (
    <ProjectEditorSection editor={editor}>
      <FieldHeader
        label={label}
        id={id}
        description={description}
        resetDisabled={!editor.draft[field]}
        onReset={() => {
          editor.update({ [field]: '' })
          void editor.save()
        }}
      />
      <Textarea
        id={id}
        aria-label={label}
        value={editor.draft[field]}
        autosize
        minRows={3}
        maxRows={10}
        maxLength={100_000}
        onChange={(event) => editor.update({ [field]: event.currentTarget.value })}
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
  return (
    <CollapsibleCard title="General" defaultOpen>
      <ProjectIdentityFields editor={editor} />
      <ProjectEditorSection editor={editor}>
        <RichTextEditor
          description={editor.draft.description}
          onDescriptionChange={(description) => editor.update({ description })}
          hideLabel
          inline
          hideToolbar={!reply.settings['workItem.richTextControls']}
        />
      </ProjectEditorSection>
    </CollapsibleCard>
  )
}

function ProjectAgentInstructions({ editor }: { editor: ProjectEditor }): React.JSX.Element {
  return (
    <CollapsibleCard title="Agent instructions">
      <ProjectNamingInstructions
        editor={editor}
        field="commitInstructions"
        label="Commit message instructions"
        description="Overrides the repository's commit message format instructions. Leave empty to use the repository instructions."
      />
      <ProjectNamingInstructions
        editor={editor}
        field="branchInstructions"
        label="Branch naming instructions"
        description="Overrides the repository's branch naming instructions. Leave empty to use the repository instructions."
      />
      <ProjectStandardsInput
        files={editor.draft.standardsFiles}
        onChange={(standardsFiles) => {
          editor.update({ standardsFiles })
          void editor.save()
        }}
      />
      <ProjectEditorSection editor={editor}>
        <ProjectChecksInput
          checks={editor.draft.checks}
          onChange={(checks) => {
            editor.update({ checks })
            void editor.save()
          }}
        />
      </ProjectEditorSection>
    </CollapsibleCard>
  )
}

/** Compares the draft with a version saved elsewhere, and follows that version while it is open. */
function ProjectComparison({
  project,
  editor
}: {
  project: Project
  editor: ProjectEditor
}): React.JSX.Element {
  const saved = useEntity(projectStore, project.id) ?? project
  const values = projectDraft(saved)
  return (
    <SavedRecordComparison
      comparison={editor.comparison}
      name={saved.name}
      saved={(field) => values[field as keyof ProjectDraft]}
      definitions={projectFieldDefinitions}
      drafted={Object.fromEntries(
        changedFields(values, editor.draft).map((field) => [field, editor.draft[field]])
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
        <UnstyledButton
          className="self-start text-sm !text-foreground-secondary hover:underline"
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
        {editor.error && <Text role="alert">{editor.error}</Text>}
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
