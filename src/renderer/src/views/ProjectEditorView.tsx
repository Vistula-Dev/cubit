import { GitHubIssuesProjectSettings } from '../integrations/github/GitHubIssuesProjectSettings'
import { ProjectStandardsInput } from '../components/projects/ProjectStandardsInput'
import { WorkItemNameInput } from '../components/workItems/WorkItemNameInput'
import { ProjectSkillPreset } from '../components/projects/ProjectSkillPreset'
import { FieldHeader } from '../components/FieldHeader'
import { CollapsibleCard } from '../components/CollapsibleCard'
import { useId, type ReactNode } from 'react'
import { GitHubProjectSettings } from '../integrations/github/GitHubProjectSettings'
import { ClickUpProjectSettings } from '../integrations/clickup/ClickUpProjectSettings'
import { Divider, Group, Stack, Text, Textarea, UnstyledButton } from '@mantine/core'
import { DeleteConfirmationControl } from '../components/DeleteConfirmationControl'
import { ProjectChecksInput } from '../components/projects/ProjectChecksInput'
import { ProjectColorInput } from '../components/projects/ProjectColorInput'
import { WorkItemDescriptionEditor } from '../components/workItems/WorkItemDescriptionEditor'
import type { Project } from '../../../shared/projects'
import { useSettings } from '../components/settings/useSettings'
import {
  useProjectEditor,
  type EditProject,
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
    <Stack
      gap="xs"
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) void editor.save()
      }}
    >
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
          onBlur={() => void editor.save()}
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

function ProjectCommitInstructions({ editor }: { editor: ProjectEditor }): React.JSX.Element {
  const id = useId()
  return (
    <ProjectEditorSection editor={editor}>
      <FieldHeader
        label="Commit message instructions"
        id={id}
        description="Overrides the repository's commit message format instructions. Leave empty to use the repository instructions."
        resetDisabled={!editor.draft.commitInstructions}
        onReset={() => {
          editor.update({ commitInstructions: '' })
          void editor.save()
        }}
      />
      <Textarea
        id={id}
        aria-label="Commit message instructions"
        value={editor.draft.commitInstructions}
        autosize
        minRows={3}
        maxRows={10}
        maxLength={100_000}
        onChange={(event) => editor.update({ commitInstructions: event.currentTarget.value })}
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
        <WorkItemDescriptionEditor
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
      <ProjectCommitInstructions editor={editor} />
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

export default function ProjectEditorView({
  project,
  onBack,
  onDelete,
  onEdit
}: ProjectEditorViewProps): React.JSX.Element {
  const editor = useProjectEditor(project, onEdit)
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
        <CollapsibleCard title="GitHub">
          <GitHubProjectSettings key={project.id} projectId={project.id} showAccount={false} />
        </CollapsibleCard>
        <CollapsibleCard title="ClickUp">
          <ClickUpProjectSettings projectId={project.id} />
        </CollapsibleCard>
        <CollapsibleCard title="GitHub Issues">
          <GitHubIssuesProjectSettings projectId={project.id} />
        </CollapsibleCard>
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
