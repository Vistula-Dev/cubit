import { Button, Checkbox, Stack, Textarea, TextInput } from '@mantine/core'
import { ideaTitleMaxLength, type Idea } from '../../../../shared/ideas/ideas'
import { ideaObjectiveMaxLength } from '../../../../shared/ideas/ideaEvidence'
import type { IdeaState } from './useIdeas'
import { buttonClass, inputClasses } from '../controlClasses'

function IdeaFields({ idea }: { idea: Idea }): React.JSX.Element {
  return (
    <Stack gap="xs">
      <TextInput
        classNames={inputClasses}
        label="Idea title"
        name="title"
        required
        maxLength={ideaTitleMaxLength}
        defaultValue={idea.title}
      />
      <Textarea
        classNames={inputClasses}
        label="Objective"
        name="objective"
        required
        maxLength={ideaObjectiveMaxLength}
        defaultValue={idea.objective}
        autosize
      />
      <Button className={buttonClass} type="submit" disabled={idea.archived}>
        Save Idea
      </Button>
    </Stack>
  )
}

export function IdeaForm({
  state,
  idea,
  onSaved
}: {
  state: IdeaState
  idea: Idea
  onSaved?: (id: string) => void
}): React.JSX.Element {
  return (
    <form
      onSubmit={async (event) => {
        event.preventDefault()
        const data = new FormData(event.currentTarget)
        const saved = await state.request({
          action: 'edit',
          ideaId: idea.id,
          title: String(data.get('title')),
          objective: String(data.get('objective'))
        })
        if (saved) onSaved?.(idea.id)
      }}
    >
      <IdeaFields idea={idea} />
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
            action: 'addQuestion',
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
