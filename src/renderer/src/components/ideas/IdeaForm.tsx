import { Button, Checkbox, Select, Stack, Textarea, TextInput } from '@mantine/core'
import type { Idea } from '../../../../shared/ideas/ideas'
import type { Project } from '../../../../shared/projects'
import type { IdeaState } from './useIdeas'
import { buttonClass, inputClasses } from '../controlClasses'

function IdeaFields({ idea, projects }: { idea?: Idea; projects: Project[] }): React.JSX.Element {
  return (
    <Stack gap="xs">
      <TextInput
        classNames={inputClasses}
        label="Idea title"
        name="title"
        description={!idea ? 'Optional: a title is taken from your description.' : undefined}
        required={Boolean(idea)}
        maxLength={200}
        defaultValue={idea?.title}
      />
      <Textarea
        classNames={inputClasses}
        label="Objective"
        name="objective"
        required
        maxLength={100_000}
        defaultValue={idea?.objective}
        autosize
      />
      {!idea && (
        <Select
          classNames={inputClasses}
          label="Project (optional)"
          name="projectId"
          clearable
          data={projects.map((project) => ({ value: project.id, label: project.name }))}
        />
      )}
      <Button className={buttonClass} type="submit" disabled={idea?.archived}>
        {idea ? 'Save Idea' : 'Create Idea'}
      </Button>
    </Stack>
  )
}

export function IdeaForm({
  state,
  projects,
  idea,
  onSaved
}: {
  state: IdeaState
  projects: Project[]
  idea?: Idea
  onSaved?: (idea: Idea) => void
}): React.JSX.Element {
  return (
    <form
      onSubmit={async (event) => {
        event.preventDefault()
        const form = event.currentTarget
        const data = new FormData(form)
        const fields = {
          title: String(data.get('title')),
          objective: String(data.get('objective'))
        }
        const reply = await state.request(
          idea
            ? { action: 'edit', ideaId: idea.id, ...fields }
            : {
                action: 'create',
                objective: fields.objective,
                ...(fields.title.trim() ? { title: fields.title } : {}),
                ...(data.get('projectId') ? { projectId: String(data.get('projectId')) } : {})
              }
        )
        if (reply) {
          onSaved?.(
            idea ? reply.ideas.find((record) => record.id === idea.id)! : reply.ideas.at(-1)!
          )
          if (!idea) form.reset()
        }
      }}
    >
      <IdeaFields idea={idea} projects={projects} />
    </form>
  )
}

export function QuestionForm({
  idea,
  state,
  onSaved
}: {
  idea: Idea
  state: IdeaState
  onSaved?: () => void
}): React.JSX.Element {
  return (
    <form
      onSubmit={async (event) => {
        event.preventDefault()
        const form = event.currentTarget
        const data = new FormData(form)
        if (
          await state.request({
            action: 'question',
            ideaId: idea.id,
            text: String(data.get('question')),
            blocking: data.has('blocking')
          })
        ) {
          form.reset()
          onSaved?.()
        }
      }}
    >
      <Stack gap="xs">
        <Textarea classNames={inputClasses} label="New question" name="question" required />
        <Checkbox
          classNames={{
            label: '!text-foreground',
            input: '!bg-background !border-foreground-secondary',
            icon: '!text-foreground'
          }}
          label="Blocks specification review"
          name="blocking"
        />
        <Button className={buttonClass} type="submit" disabled={idea.archived}>
          Add question
        </Button>
      </Stack>
    </form>
  )
}
