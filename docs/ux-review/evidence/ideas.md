# Interaction evidence · ideas

[Review guide](../README.md) · [File map](files.md)

Line links target the development snapshot. Each entry identifies a control, event binding, visual state or data request. Follow the line for surrounding conditions and full callbacks. Shared controls and their callers can both appear.

## BreakdownFields.tsx

[Open source](../../../src/renderer/src/components/ideas/BreakdownFields.tsx)

- [L49](../../../src/renderer/src/components/ideas/BreakdownFields.tsx#L49) `MultiSelect {label}` `onChange {(next) => { setValues(next) onChange() }}`
- [L64](../../../src/renderer/src/components/ideas/BreakdownFields.tsx#L64) `input`
- [L97](../../../src/renderer/src/components/ideas/BreakdownFields.tsx#L97) `References "Requirement references"` `onChange {onChange}`
- [L105](../../../src/renderer/src/components/ideas/BreakdownFields.tsx#L105) `References "Decision references"` `onChange {onChange}`
- [L113](../../../src/renderer/src/components/ideas/BreakdownFields.tsx#L113) `References "Required code blockers"` `onChange {onChange}`
- [L219](../../../src/renderer/src/components/ideas/BreakdownFields.tsx#L219) `Modal "Merge ticket"` `onClose {onClose}`
- [L232](../../../src/renderer/src/components/ideas/BreakdownFields.tsx#L232) `Select "Merge into"` `onChange {setTarget}`
- [L242](../../../src/renderer/src/components/ideas/BreakdownFields.tsx#L242) `Button Merge` `disabled {!target}` `onClick {() => { if (target) onMerge(target) onClose() }}`
- [L262](../../../src/renderer/src/components/ideas/BreakdownFields.tsx#L262) `IconButton "Split ticket"` `disabled {!props.editing}` `onClick {props.onSplit}`
- [L268](../../../src/renderer/src/components/ideas/BreakdownFields.tsx#L268) `IconButton "Merge ticket"` `disabled {!props.editing || props.content.tickets.length < 2}` `onClick {() => setOpened(true)}`
- [L274](../../../src/renderer/src/components/ideas/BreakdownFields.tsx#L274) `IconButton "Remove ticket"` `disabled {!props.editing || props.content.tickets.length < 2}` `onClick {props.onRemove}`
- [L281](../../../src/renderer/src/components/ideas/BreakdownFields.tsx#L281) `MergeDialog` `onClose {() => setOpened(false)}`
- [L296](../../../src/renderer/src/components/ideas/BreakdownFields.tsx#L296) ``Tooltip {`Ticket ID: ${props.ticket.id}`}``
- [L297](../../../src/renderer/src/components/ideas/BreakdownFields.tsx#L297) `Text` `tabIndex {0}`
- [L323](../../../src/renderer/src/components/ideas/BreakdownFields.tsx#L323) `Select "Coverage disposition"` `onChange {onChange}`
- [L399](../../../src/renderer/src/components/ideas/BreakdownFields.tsx#L399) `IconButton "Refresh coverage preview"` `disabled {!editing}` `onClick {onRefresh}`
- [L407](../../../src/renderer/src/components/ideas/BreakdownFields.tsx#L407) `RequirementCoverage` `onChange {onChange}`

## IdeaBreakdown.tsx

[Open source](../../../src/renderer/src/components/ideas/IdeaBreakdown.tsx)

- [L75](../../../src/renderer/src/components/ideas/IdeaBreakdown.tsx#L75) `IconButton {label}` `disabled {disabled}` `onClick {() => void request(input)}`
- [L93](../../../src/renderer/src/components/ideas/IdeaBreakdown.tsx#L93) `BreakdownCommand "Mark breakdown reviewed"` `disabled {blocked || Boolean(breakdown.reviewedAt)}`
- [L104](../../../src/renderer/src/components/ideas/IdeaBreakdown.tsx#L104) `BreakdownCommand {breakdown.batch ? 'Reconcile local batch' : 'Create local Work Item batch'}` `disabled {blocked || !breakdown.reviewedAt || !workspace.idea.projectId}`
- [L141](../../../src/renderer/src/components/ideas/IdeaBreakdown.tsx#L141) `StageModelSelect` `disabled {blocked || dirty || !revision.reviewedAt}`
- [L150](../../../src/renderer/src/components/ideas/IdeaBreakdown.tsx#L150) `BreakdownCommand "Generate task breakdown"` `disabled {blocked || dirty || !revision.reviewedAt}`
- [L165](../../../src/renderer/src/components/ideas/IdeaBreakdown.tsx#L165) `IconButton "Cancel generation"` `onClick {() => void workspace.state.request({ action: 'cancelGeneration', ideaId: workspace.idea.id }) }`
- [L176](../../../src/renderer/src/components/ideas/IdeaBreakdown.tsx#L176) `IconButton "Save breakdown draft"` `disabled {blocked || !dirty}` `onClick {() => void save()}`
- [L223](../../../src/renderer/src/components/ideas/IdeaBreakdown.tsx#L223) `IconButton "Add ticket"` `disabled {!editing || count >= 100}` `onClick {() => { const current = read() change({ ...current, tickets: [ ...current.tickets, { id: crypto…`
- [L269](../../../src/renderer/src/components/ideas/IdeaBreakdown.tsx#L269) `IconButton "Previous ticket"` `disabled {index <= 0}` `onClick {() => navigate(index - 1)}`
- [L278](../../../src/renderer/src/components/ideas/IdeaBreakdown.tsx#L278) `IconButton "Next ticket"` `disabled {index >= count - 1}` `onClick {() => navigate(index + 1)}`
- [L304](../../../src/renderer/src/components/ideas/IdeaBreakdown.tsx#L304) `TicketFields` `onChange {onDirty}` `onSplit {() => { const current = read() const source = current.tickets.find(({ id }) => id === ticket.id)! change({ …` `onRemove {() => { const current = read() change({ ...current, tickets: current.tickets .filte…` `onMerge {(target) => { const merged = mergeTickets(read(), ticket.id, target) change(merged) setIndex(merged.tickets.findIndex(({ id }…`
- [L453](../../../src/renderer/src/components/ideas/IdeaBreakdown.tsx#L453) `form` `onChange {editor.markDirty}` `onSubmit {(event) => { event.preventDefault() void editor.save() }}`
- [L463](../../../src/renderer/src/components/ideas/IdeaBreakdown.tsx#L463) `BreakdownTickets` `onDirty {editor.markDirty}`
- [L476](../../../src/renderer/src/components/ideas/IdeaBreakdown.tsx#L476) `BreakdownCoverage` `onChange {editor.markDirty}` `onRefresh {() => { if (editor.dirty) editor.snapshot(editor.read()) }}`
- [L544](../../../src/renderer/src/components/ideas/IdeaBreakdown.tsx#L544) `IconButton {editing && !disabled ? 'Finish editing breakdown' : 'Edit breakdown'}` `disabled {disabled}` `onClick {() => { if (editing && editor.dirty) editor.snapshot(editor.read()) setEditing(!editing) }}`
- [L553](../../../src/renderer/src/components/ideas/IdeaBreakdown.tsx#L553) `IconButton "Discard breakdown edits"` `disabled {pending || !editor.dirty}` `onClick {editor.discard}`

## IdeaDelivery.tsx

[Open source](../../../src/renderer/src/components/ideas/IdeaDelivery.tsx)

- [L81](../../../src/renderer/src/components/ideas/IdeaDelivery.tsx#L81) `Button` `disabled {disabled}` `onClick {onAdopt}`
- [L122](../../../src/renderer/src/components/ideas/IdeaDelivery.tsx#L122) `Stack` `hover:bg-background-secondary/60`
- [L126](../../../src/renderer/src/components/ideas/IdeaDelivery.tsx#L126) ``UnstyledButton {`Open Work Item: ${item.name}`}`` `onClick {() => props.onOpenWorkItem(item.id)}` `focus-visible:ring-1 focus-visible:ring-foreground`
- [L139](../../../src/renderer/src/components/ideas/IdeaDelivery.tsx#L139) `ImpactAction` `disabled {pending || props.idea.archived || !revision.reviewedAt}` `onAdopt {() => void adopt()}`

## IdeaDialogs.tsx

[Open source](../../../src/renderer/src/components/ideas/IdeaDialogs.tsx)

- [L32](../../../src/renderer/src/components/ideas/IdeaDialogs.tsx#L32) `Textarea "Proposed finding"` `autoFocus autoFocus`
- [L49](../../../src/renderer/src/components/ideas/IdeaDialogs.tsx#L49) `input`
- [L51](../../../src/renderer/src/components/ideas/IdeaDialogs.tsx#L51) `SourceLinks` `onSource {onSource}`
- [L60](../../../src/renderer/src/components/ideas/IdeaDialogs.tsx#L60) `Button Save finding` `disabled {idea.archived}`
- [L80](../../../src/renderer/src/components/ideas/IdeaDialogs.tsx#L80) `form` `onSubmit {async (event) => { event.preventDefault() const data = new FormData(event.currentTarget) if ( await state.request({ action: '…`
- [L110](../../../src/renderer/src/components/ideas/IdeaDialogs.tsx#L110) `form` `onSubmit {async (event) => { event.preventDefault() if (projectId && (await state.request({ action: 'attach', ideaId: idea.id, projectId }))) onClose() …`
- [L122](../../../src/renderer/src/components/ideas/IdeaDialogs.tsx#L122) `Select "Attach existing Project"` `onChange {setProjectId}`
- [L130](../../../src/renderer/src/components/ideas/IdeaDialogs.tsx#L130) `Button Attach Project` `disabled {idea.archived || !projectId || projectId === idea.projectId}`
- [L156](../../../src/renderer/src/components/ideas/IdeaDialogs.tsx#L156) `Button Use discussion summary` `disabled {!suggestion || idea.archived}` `onClick {() => suggestion && setSummary({ title: suggestion.title, objective: suggestion.objective }) }`
- [L166](../../../src/renderer/src/components/ideas/IdeaDialogs.tsx#L166) `IdeaForm` `onSaved {onClose}`
- [L195](../../../src/renderer/src/components/ideas/IdeaDialogs.tsx#L195) `QuestionForm` `onSaved {onClose}`
- [L215](../../../src/renderer/src/components/ideas/IdeaDialogs.tsx#L215) `Modal {props.dialog ? titles[props.dialog] : ''}` `onClose {props.onClose}`

## IdeaDiscussionSuggestions.tsx

[Open source](../../../src/renderer/src/components/ideas/IdeaDiscussionSuggestions.tsx)

- [L25](../../../src/renderer/src/components/ideas/IdeaDiscussionSuggestions.tsx#L25) `StageModelSelect` `disabled {idea.archived || discovery.pending}`
- [L26](../../../src/renderer/src/components/ideas/IdeaDiscussionSuggestions.tsx#L26) `IconButton "Refresh from discussion"` `disabled {idea.archived || discovery.pending}` `onClick {() => void discovery.refresh()}`
- [L59](../../../src/renderer/src/components/ideas/IdeaDiscussionSuggestions.tsx#L59) `Button` `disabled {disabled}` `loading {pending}` `onClick {async () => { setPending(true) return await (async () => { await onConfirm() })().finally(() => { setPending(false) })…`
- [L97](../../../src/renderer/src/components/ideas/IdeaDiscussionSuggestions.tsx#L97) `IconButton "Keep finding"` `disabled {idea.archived || pending}` `onClick {async () => { setPending(true) return await (async () => { await state.request({ action: 'propose', ideaId: idea.id, ...finding }) …`
- [L111](../../../src/renderer/src/components/ideas/IdeaDiscussionSuggestions.tsx#L111) `SourceLinks` `onSource {onSource}`
- [L141](../../../src/renderer/src/components/ideas/IdeaDiscussionSuggestions.tsx#L141) `Tooltip "Suggested review blocker"`
- [L169](../../../src/renderer/src/components/ideas/IdeaDiscussionSuggestions.tsx#L169) `IconButton "Track question"` `disabled {disabled}` `onClick {onTrack}`
- [L175](../../../src/renderer/src/components/ideas/IdeaDiscussionSuggestions.tsx#L175) `IconButton "Discard suggested question"` `disabled {disabled}` `onClick {onDiscard}`
- [L216](../../../src/renderer/src/components/ideas/IdeaDiscussionSuggestions.tsx#L216) `SuggestedQuestionActions` `disabled {idea.archived || pending}` `onTrack {() => void act('addQuestion')}` `onDiscard {() => void act('dismissQuestion')}`
- [L222](../../../src/renderer/src/components/ideas/IdeaDiscussionSuggestions.tsx#L222) `SourceLinks` `onSource {onSource}`
- [L262](../../../src/renderer/src/components/ideas/IdeaDiscussionSuggestions.tsx#L262) `SourceLinks` `onSource {onSource}`
- [L265](../../../src/renderer/src/components/ideas/IdeaDiscussionSuggestions.tsx#L265) `SuggestionAction Confirm answer` `disabled {idea.archived}` `onConfirm {() => state.request({ action: 'confirmAnswer', ideaId: idea.id, ...answer })}`

## IdeaForm.tsx

[Open source](../../../src/renderer/src/components/ideas/IdeaForm.tsx)

- [L37](../../../src/renderer/src/components/ideas/IdeaForm.tsx#L37) `Button` `disabled {idea?.archived}`
- [L56](../../../src/renderer/src/components/ideas/IdeaForm.tsx#L56) `form` `onSubmit {async (event) => { event.preventDefault() const form = event.currentTarget const data = new FormData(form) const fields = { title…`
- [L95](../../../src/renderer/src/components/ideas/IdeaForm.tsx#L95) `form` `onSubmit {async (event) => { event.preventDefault() const form = event.currentTarget const data = new FormData(form) if ( await state.reque…`
- [L124](../../../src/renderer/src/components/ideas/IdeaForm.tsx#L124) `Button Add question` `disabled {idea.archived}`

## IdeaProjectCreator.tsx

[Open source](../../../src/renderer/src/components/ideas/IdeaProjectCreator.tsx)

- [L59](../../../src/renderer/src/components/ideas/IdeaProjectCreator.tsx#L59) `window.api.ideas.request action: 'projectDefaults'`
- [L105](../../../src/renderer/src/components/ideas/IdeaProjectCreator.tsx#L105) `window.api.ideas.request action: 'attach'`
- [L147](../../../src/renderer/src/components/ideas/IdeaProjectCreator.tsx#L147) `Button Create project from Idea` `disabled {props.idea.archived || !discussed || active || props.discovery.pending}` `loading {creator.pending}` `onClick {() => void creator.open()}`
- [L163](../../../src/renderer/src/components/ideas/IdeaProjectCreator.tsx#L163) `NewProjectModal` `onDraftChange {creator.update}` `disabled {props.idea.archived || active}` `onClose {creator.close}` `onCreateProject {creator.create}`

## IdeaSidebar.tsx

[Open source](../../../src/renderer/src/components/ideas/IdeaSidebar.tsx)

- [L38](../../../src/renderer/src/components/ideas/IdeaSidebar.tsx#L38) `Textarea "Human answer"` `onChange {() => { edited.current = true }}`
- [L66](../../../src/renderer/src/components/ideas/IdeaSidebar.tsx#L66) `form` `onSubmit {async (event) => { event.preventDefault() const answer = String(new FormData(event.currentTarget).get('answer')) setPending(true) return awa…`
- [L94](../../../src/renderer/src/components/ideas/IdeaSidebar.tsx#L94) `Button Save answer` `disabled {idea.archived}` `loading {pending}`
- [L113](../../../src/renderer/src/components/ideas/IdeaSidebar.tsx#L113) `IconButton "Edit answer"` `disabled {props.idea.archived}` `onClick {() => setOpened(true)}`
- [L119](../../../src/renderer/src/components/ideas/IdeaSidebar.tsx#L119) `Modal "Edit answer"` `onClose {() => setOpened(false)}`
- [L132](../../../src/renderer/src/components/ideas/IdeaSidebar.tsx#L132) `AnswerFields` `onSaved {() => { setOpened(false) setVersion((current) => current + 1) }}`
- [L161](../../../src/renderer/src/components/ideas/IdeaSidebar.tsx#L161) `details`
- [L162](../../../src/renderer/src/components/ideas/IdeaSidebar.tsx#L162) `summary` `cursor-pointer`
- [L172](../../../src/renderer/src/components/ideas/IdeaSidebar.tsx#L172) `SuggestedAnswer` `onSource {onSource}`
- [L181](../../../src/renderer/src/components/ideas/IdeaSidebar.tsx#L181) `IconButton "Research this question"` `disabled {idea.archived}` `onClick {() => onResearchQuestion(question)}`
- [L223](../../../src/renderer/src/components/ideas/IdeaSidebar.tsx#L223) `Button` `disabled {!revision && (!discussed || discussionBytes > ideaDiscussionMaxBytes)}` `onClick {onSpecification}` `hover:!bg-foreground/10`
- [L262](../../../src/renderer/src/components/ideas/IdeaSidebar.tsx#L262) `IconButton "Edit objective"` `disabled {idea.archived}` `onClick {() => onDialog('edit')}`
- [L276](../../../src/renderer/src/components/ideas/IdeaSidebar.tsx#L276) `IconButton {project ? 'Change Project' : 'Attach Project'}` `disabled {idea.archived || !projects.length}` `onClick {() => onDialog('project')}`
- [L285](../../../src/renderer/src/components/ideas/IdeaSidebar.tsx#L285) `IdeaProjectCreator` `onCreateProject {onCreateProject}`
- [L303](../../../src/renderer/src/components/ideas/IdeaSidebar.tsx#L303) `IdeaNextStep` `onSpecification {props.onSpecification}`
- [L309](../../../src/renderer/src/components/ideas/IdeaSidebar.tsx#L309) `IdeaIdentity` `onDialog {props.onDialog}` `onCreateProject {props.onCreateProject}`
- [L323](../../../src/renderer/src/components/ideas/IdeaSidebar.tsx#L323) `IconButton "Add question"` `disabled {idea.archived}` `onClick {() => props.onDialog('question')}`
- [L336](../../../src/renderer/src/components/ideas/IdeaSidebar.tsx#L336) `QuestionAnswer` `onResearchQuestion {props.onResearchQuestion}`
- [L360](../../../src/renderer/src/components/ideas/IdeaSidebar.tsx#L360) `Menu.Target`
- [L361](../../../src/renderer/src/components/ideas/IdeaSidebar.tsx#L361) `Button Change status` `disabled {disabled}` `hover:!bg-background-secondary`
- [L372](../../../src/renderer/src/components/ideas/IdeaSidebar.tsx#L372) `Menu.Item Leave unresolved` `onClick {() => onDecide('proposed')}` `hover:!bg-background-secondary`
- [L378](../../../src/renderer/src/components/ideas/IdeaSidebar.tsx#L378) `Menu.Item` `onClick {() => onDecide(finding.status === 'adopted' ? 'rejected' : 'adopted')}` `hover:!bg-background-secondary`
- [L402](../../../src/renderer/src/components/ideas/IdeaSidebar.tsx#L402) `Button Adopt decision` `disabled {idea.archived}` `onClick {() => decide('adopted')}`
- [L411](../../../src/renderer/src/components/ideas/IdeaSidebar.tsx#L411) `Button Reject` `disabled {idea.archived}` `onClick {() => decide('rejected')}` `hover:!bg-background-secondary`
- [L424](../../../src/renderer/src/components/ideas/IdeaSidebar.tsx#L424) `IconButton "Leave unresolved"` `disabled {idea.archived}` `onClick {() => decide('proposed')}`
- [L430](../../../src/renderer/src/components/ideas/IdeaSidebar.tsx#L430) `IconButton "Reject finding"` `disabled {idea.archived}` `onClick {() => decide('rejected')}`
- [L438](../../../src/renderer/src/components/ideas/IdeaSidebar.tsx#L438) `FindingStatusMenu` `disabled {idea.archived}` `onDecide {decide}`
- [L456](../../../src/renderer/src/components/ideas/IdeaSidebar.tsx#L456) `SourceLinks` `onSource {onSource}`
- [L505](../../../src/renderer/src/components/ideas/IdeaSidebar.tsx#L505) `details`
- [L506](../../../src/renderer/src/components/ideas/IdeaSidebar.tsx#L506) `summary Rejected findings ( )` `cursor-pointer`
- [L513](../../../src/renderer/src/components/ideas/IdeaSidebar.tsx#L513) `Button Save a reply` `disabled { idea.archived || !conversations.some((conversation) => conversation.turns.some( (turn) => turn.status === 'c…` `onClick {() => onDialog('finding')}` `hover:!bg-background-secondary`

## IdeaSources.tsx

[Open source](../../../src/renderer/src/components/ideas/IdeaSources.tsx)

- [L22](../../../src/renderer/src/components/ideas/IdeaSources.tsx#L22) `MultiSelect {label}` `onChange {onChange}`
- [L65](../../../src/renderer/src/components/ideas/IdeaSources.tsx#L65) `Tooltip {label}`
- [L73](../../../src/renderer/src/components/ideas/IdeaSources.tsx#L73) `ActionIcon {label}` `onClick {() => onSource(source)}` `hover:!bg-foreground-secondary/50`

## IdeaSpecification.tsx

[Open source](../../../src/renderer/src/components/ideas/IdeaSpecification.tsx)

- [L85](../../../src/renderer/src/components/ideas/IdeaSpecification.tsx#L85) `SourceSelect` `onChange {onDirty}`
- [L91](../../../src/renderer/src/components/ideas/IdeaSpecification.tsx#L91) `Button Remove requirement` `onClick {onRemove}` `disabled {!canRemove}`
- [L116](../../../src/renderer/src/components/ideas/IdeaSpecification.tsx#L116) `RequirementFields` `onDirty {onDirty}` `onRemove {() => { if (ids.length > 1) { setIds((current) => current.filter((value) => value !== id)) onDirty() } }}`
- [L132](../../../src/renderer/src/components/ideas/IdeaSpecification.tsx#L132) `input`
- [L133](../../../src/renderer/src/components/ideas/IdeaSpecification.tsx#L133) `Button Add requirement` `onClick {() => { setIds((current) => [...current, crypto.randomUUID()]) onDirty() }}`
- [L164](../../../src/renderer/src/components/ideas/IdeaSpecification.tsx#L164) `RequirementList` `onDirty {onDirty}`
- [L167](../../../src/renderer/src/components/ideas/IdeaSpecification.tsx#L167) `SourceSelect` `onChange {onDirty}`
- [L195](../../../src/renderer/src/components/ideas/IdeaSpecification.tsx#L195) `SpecificationFields` `onDirty {onDirty}`
- [L214](../../../src/renderer/src/components/ideas/IdeaSpecification.tsx#L214) `Menu.Target`
- [L224](../../../src/renderer/src/components/ideas/IdeaSpecification.tsx#L224) `Menu.Item Draft from discussion` `disabled {archived || draft.dirty || draft.pending || draft.discussionTooLong}` `onClick {() => void draft.generate()}`
- [L231](../../../src/renderer/src/components/ideas/IdeaSpecification.tsx#L231) `Menu.Item Discard edits` `disabled {draft.pending || !draft.dirty}` `onClick {draft.reload}`
- [L269](../../../src/renderer/src/components/ideas/IdeaSpecification.tsx#L269) `StageModelSelect` `disabled {archived || draft.pending}`
- [L271](../../../src/renderer/src/components/ideas/IdeaSpecification.tsx#L271) `Button Cancel generation` `onClick {() => void window.api.ideas.request({ action: 'cancelGeneration', ideaId: idea.id }) }`
- [L274](../../../src/renderer/src/components/ideas/IdeaSpecification.tsx#L274) `window.api.ideas.request action: 'cancelGeneration'`
- [L297](../../../src/renderer/src/components/ideas/IdeaSpecification.tsx#L297) `Button` `disabled {draft.pending || archived}` `onClick {toggleEdit}` `hover:!bg-foreground/10`
- [L306](../../../src/renderer/src/components/ideas/IdeaSpecification.tsx#L306) `Button "Save specification draft"` `disabled {draft.pending || archived || !draft.dirty || (!content && !editing)}`
- [L342](../../../src/renderer/src/components/ideas/IdeaSpecification.tsx#L342) `Button` `disabled {draft.pending}` `onClick {draft.reload}`
- [L367](../../../src/renderer/src/components/ideas/IdeaSpecification.tsx#L367) `SpecificationDocument` `onSource {props.onSource}`
- [L380](../../../src/renderer/src/components/ideas/IdeaSpecification.tsx#L380) `fieldset` `disabled {draft.pending || props.idea.archived}`
- [L385](../../../src/renderer/src/components/ideas/IdeaSpecification.tsx#L385) `DraftFields` `onDirty {draft.markDirty}`
- [L400](../../../src/renderer/src/components/ideas/IdeaSpecification.tsx#L400) `form` `onChange {draft.markDirty}` `onSubmit {async (event) => { event.preventDefault() await draft.save() }}`
- [L437](../../../src/renderer/src/components/ideas/IdeaSpecification.tsx#L437) ``Button {`Review revision ${revision.number}`}`` `disabled { dirty || idea.archived || Boolean(revision.reviewedAt) || blocking || contextChanged || revision.id !== revis…` `onClick {() => void state.request({ action: 'reviewSpecification', ideaId: idea.id, revisionId: revision.id }) }`
- [L479](../../../src/renderer/src/components/ideas/IdeaSpecification.tsx#L479) `SpecificationDraft` `onDirty {setDirty}` `onRevision {setRevisionId}`
- [L482](../../../src/renderer/src/components/ideas/IdeaSpecification.tsx#L482) `details`
- [L483](../../../src/renderer/src/components/ideas/IdeaSpecification.tsx#L483) `summary Compare saved revisions` `cursor-pointer`

## IdeaSpecificationActions.tsx

[Open source](../../../src/renderer/src/components/ideas/IdeaSpecificationActions.tsx)

- [L28](../../../src/renderer/src/components/ideas/IdeaSpecificationActions.tsx#L28) `Button` `disabled {!revision && exceedsIdeaDiscussionLimit(conversations)}` `onClick {onOpen}` `hover:!bg-foreground/10`
- [L42](../../../src/renderer/src/components/ideas/IdeaSpecificationActions.tsx#L42) `Button Review specification` `onClick {onOpen}`

## SpecificationComparison.tsx

[Open source](../../../src/renderer/src/components/ideas/SpecificationComparison.tsx)

- [L95](../../../src/renderer/src/components/ideas/SpecificationComparison.tsx#L95) `SourceLinks` `onSource {onSource}`
- [L124](../../../src/renderer/src/components/ideas/SpecificationComparison.tsx#L124) `SourceLinks` `onSource {onSource}`
- [L178](../../../src/renderer/src/components/ideas/SpecificationComparison.tsx#L178) `SourceLinks` `onSource {onSource}`
- [L218](../../../src/renderer/src/components/ideas/SpecificationComparison.tsx#L218) `Select "Earlier revision"` `onChange {setBeforeId}`
- [L225](../../../src/renderer/src/components/ideas/SpecificationComparison.tsx#L225) `Select "Later revision"` `onChange {setAfterId}`
- [L235](../../../src/renderer/src/components/ideas/SpecificationComparison.tsx#L235) `RevisionContent` `onSource {onSource}`
- [L242](../../../src/renderer/src/components/ideas/SpecificationComparison.tsx#L242) `RevisionContent` `onSource {onSource}`

## SpecificationDocument.tsx

[Open source](../../../src/renderer/src/components/ideas/SpecificationDocument.tsx)

- [L77](../../../src/renderer/src/components/ideas/SpecificationDocument.tsx#L77) `SourceLinks` `onSource {props.onSource}`

## StageModelSelect.tsx

[Open source](../../../src/renderer/src/components/ideas/StageModelSelect.tsx)

- [L16](../../../src/renderer/src/components/ideas/StageModelSelect.tsx#L16) `ModelTargetSelect` `disabled {disabled}` `onSelect {stage.select}`

## useIdeaDiscussion.ts

[Open source](../../../src/renderer/src/components/ideas/useIdeaDiscussion.ts)

- [L48](../../../src/renderer/src/components/ideas/useIdeaDiscussion.ts#L48) `window.api.ideas.request action: 'extract'`
- [L67](../../../src/renderer/src/components/ideas/useIdeaDiscussion.ts#L67) `setTimeout`

## useIdeas.ts

[Open source](../../../src/renderer/src/components/ideas/useIdeas.ts)

- [L25](../../../src/renderer/src/components/ideas/useIdeas.ts#L25) `window.api.ideas .request`
- [L40](../../../src/renderer/src/components/ideas/useIdeas.ts#L40) `window.api.ideas.onChanged`

## useSpecificationGeneration.ts

[Open source](../../../src/renderer/src/components/ideas/useSpecificationGeneration.ts)

- [L77](../../../src/renderer/src/components/ideas/useSpecificationGeneration.ts#L77) `window.api.ideas.request action: 'generateSpecification'`
- [L98](../../../src/renderer/src/components/ideas/useSpecificationGeneration.ts#L98) `setTimeout`
