import { Stack, Text, Textarea } from '@mantine/core'
import type { Conversation } from '../../../../shared/conversations'
import type { Idea } from '../../../../shared/ideas/ideas'
import type { SpecificationTextField } from '../../../../shared/ideas/specificationDraft'
import { inputClasses } from '../controlClasses'
import { FieldProblem } from './FieldProblem'
import { SourceSelect } from './IdeaSources'
import { RequirementEditor } from './RequirementEditor'
import type { SpecificationDraftStore } from './SpecificationDraftStore'
import { useDraftPart } from './useDraftPart'

function DraftTextField({
  store,
  field,
  label,
  required = false
}: {
  store: SpecificationDraftStore
  field: SpecificationTextField
  label: string
  required?: boolean
}): React.JSX.Element {
  const value = useDraftPart(store, (draft) => draft[field])
  return (
    <div>
      <Textarea
        classNames={inputClasses}
        data-specification-field={field}
        label={label}
        value={value}
        required={required}
        autosize
        onChange={(event) => store.setField(field, event.currentTarget.value)}
      />
      <FieldProblem field={field} />
    </div>
  )
}

function DraftSources({
  store,
  conversations
}: {
  store: SpecificationDraftStore
  conversations: Conversation[]
}): React.JSX.Element {
  const sources = useDraftPart(store, (draft) => draft.sources)
  return (
    <div data-specification-field="sources">
      <SourceSelect
        conversations={conversations}
        sources={sources}
        onChange={(next) => store.setSources(next)}
      />
      <FieldProblem field="sources" />
    </div>
  )
}

/** The Structured view: every field and relationship of the draft. */
export function SpecificationEditor({
  store,
  idea,
  conversations,
  pending
}: {
  store: SpecificationDraftStore
  idea: Idea
  conversations: Conversation[]
  pending: boolean
}): React.JSX.Element {
  return (
    <Stack>
      <Text size="sm">
        This draft comes from your discussion. Check it, edit anything that needs changing, then
        save and mark the agreed revision reviewed. Unresolved questions remain open.
      </Text>
      <Stack gap="xs">
        <DraftTextField store={store} field="problem" label="Problem" required />
        <DraftTextField store={store} field="intendedBehavior" label="Intended behavior" required />
        <RequirementEditor
          store={store}
          idea={idea}
          conversations={conversations}
          pending={pending}
        />
        <DraftTextField store={store} field="constraints" label="Constraints" />
        <DraftTextField store={store} field="nonGoals" label="Non-goals" />
        <DraftSources store={store} conversations={conversations} />
      </Stack>
    </Stack>
  )
}
