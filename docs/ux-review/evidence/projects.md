# Interaction evidence · projects

[Review guide](../README.md) · [File map](files.md)

Line links target the development snapshot. Each entry identifies a control, event binding, visual state or data request. Follow the line for surrounding conditions and full callbacks. Shared controls and their callers can both appear.

## NewProjectModal.tsx

[Open source](../../../src/renderer/src/components/projects/NewProjectModal.tsx)

- [L67](../../../src/renderer/src/components/projects/NewProjectModal.tsx#L67) `ProjectFormFields` `onColorChange {onColorChange}` `onDescriptionChange {onDescriptionChange}` `onNameChange {onNameChange}`
- [L75](../../../src/renderer/src/components/projects/NewProjectModal.tsx#L75) `RepositoryCreationFields` `onDraftChange {onRepositoryChange}`
- [L131](../../../src/renderer/src/components/projects/NewProjectModal.tsx#L131) `onRepositoryChange: (repository) => onDraftChange?.({ repository })`
- [L132](../../../src/renderer/src/components/projects/NewProjectModal.tsx#L132) `onNameChange: (value) => { setName(value) onDraftChange?.({ name: value }) }`
- [L136](../../../src/renderer/src/components/projects/NewProjectModal.tsx#L136) `onDescriptionChange: (value) => { setDescription(value) onDraftChange?.({ description: value }) }`
- [L140](../../../src/renderer/src/components/projects/NewProjectModal.tsx#L140) `onColorChange: (value) => { setColor(value) onDraftChange?.({ color: value }) }`
- [L144](../../../src/renderer/src/components/projects/NewProjectModal.tsx#L144) `onSubmit: createProject`
- [L149](../../../src/renderer/src/components/projects/NewProjectModal.tsx#L149) `const { creating, onSubmit, ...fields } = useProjectCreation(props)`
- [L152](../../../src/renderer/src/components/projects/NewProjectModal.tsx#L152) `form` `onSubmit {onSubmit}`
- [L153](../../../src/renderer/src/components/projects/NewProjectModal.tsx#L153) `fieldset` `disabled {creating || props.disabled}`
- [L156](../../../src/renderer/src/components/projects/NewProjectModal.tsx#L156) `Button Create` `loading {creating}`
- [L179](../../../src/renderer/src/components/projects/NewProjectModal.tsx#L179) `Modal "New Project"` `onClose {onClose}`
- [L191](../../../src/renderer/src/components/projects/NewProjectModal.tsx#L191) `NewProjectForm` `onCreateProject {onCreateProject}` `onCreated {onClose}` `onDraftChange {onDraftChange}` `disabled {disabled}`

## ProjectChecksInput.tsx

[Open source](../../../src/renderer/src/components/projects/ProjectChecksInput.tsx)

- [L22](../../../src/renderer/src/components/projects/ProjectChecksInput.tsx#L22) `TextInput "Name"` `onChange {(event) => update({ ...draft, name: event.currentTarget.value })}`
- [L29](../../../src/renderer/src/components/projects/ProjectChecksInput.tsx#L29) `Textarea "Command / script"` `onChange {(event) => update({ ...draft, script: event.currentTarget.value })}`
- [L54](../../../src/renderer/src/components/projects/ProjectChecksInput.tsx#L54) `Modal "Discard unsaved changes?"` `onClose {keepEditing}`
- [L56](../../../src/renderer/src/components/projects/ProjectChecksInput.tsx#L56) `Button Keep editing` `onClick {keepEditing}`
- [L59](../../../src/renderer/src/components/projects/ProjectChecksInput.tsx#L59) `Button Discard` `onClick {discard}`
- [L86](../../../src/renderer/src/components/projects/ProjectChecksInput.tsx#L86) `Modal {creating ? 'New check' : 'Edit check'}` `onClose {close}`
- [L90](../../../src/renderer/src/components/projects/ProjectChecksInput.tsx#L90) `Button Cancel` `onClick {close}`
- [L93](../../../src/renderer/src/components/projects/ProjectChecksInput.tsx#L93) `Button Save` `disabled {!parsed.success}` `onClick {() => { if (parsed.success) onSave(parsed.data) }}`
- [L104](../../../src/renderer/src/components/projects/ProjectChecksInput.tsx#L104) `DiscardCheckModal`
- [L126](../../../src/renderer/src/components/projects/ProjectChecksInput.tsx#L126) ``ActionIcon {`Edit ${check.name}`}`` `onClick {edit}`
- [L133](../../../src/renderer/src/components/projects/ProjectChecksInput.tsx#L133) ``ActionIcon {`Delete ${check.name}`}`` `onClick {remove}`
- [L187](../../../src/renderer/src/components/projects/ProjectChecksInput.tsx#L187) `ChecksTable` `onChange {onChange}`
- [L188](../../../src/renderer/src/components/projects/ProjectChecksInput.tsx#L188) `Button New check` `disabled {checks.length >= 100}` `onClick {() => setEditing({ id: crypto.randomUUID(), name: '', script: '' })}`
- [L197](../../../src/renderer/src/components/projects/ProjectChecksInput.tsx#L197) `CheckEditor` `onClose {() => setEditing(null)}` `onSave {(check) => { onChange( checks.some(({ id }) => id === check.id) ? checks.map((candidate) => (candidate.id === check.id ? check : ca…`

## ProjectColorInput.tsx

[Open source](../../../src/renderer/src/components/projects/ProjectColorInput.tsx)

- [L32](../../../src/renderer/src/components/projects/ProjectColorInput.tsx#L32) `Popover` `onChange {setOpened}`
- [L33](../../../src/renderer/src/components/projects/ProjectColorInput.tsx#L33) `Popover.Target`
- [L34](../../../src/renderer/src/components/projects/ProjectColorInput.tsx#L34) `ColorSwatch "Project color"` `onClick {() => setOpened((current) => !current)}` `cursor-pointer`
- [L44](../../../src/renderer/src/components/projects/ProjectColorInput.tsx#L44) `Popover.Dropdown`
- [L46](../../../src/renderer/src/components/projects/ProjectColorInput.tsx#L46) `ColorPicker` `onChange {onChange}`
- [L48](../../../src/renderer/src/components/projects/ProjectColorInput.tsx#L48) `TextInput` `readOnly readOnly`
- [L49](../../../src/renderer/src/components/projects/ProjectColorInput.tsx#L49) `ActionIcon "Pick a color from the screen"` `disabled {!supported}` `onClick {pickColor}`

## ProjectFormFields.tsx

[Open source](../../../src/renderer/src/components/projects/ProjectFormFields.tsx)

- [L28](../../../src/renderer/src/components/projects/ProjectFormFields.tsx#L28) `TextInput "Name"` `onChange {(event) => onNameChange(event.currentTarget.value)}`
- [L36](../../../src/renderer/src/components/projects/ProjectFormFields.tsx#L36) `ProjectColorInput` `onChange {onColorChange}`
- [L38](../../../src/renderer/src/components/projects/ProjectFormFields.tsx#L38) `Textarea "Description"` `onChange {(event) => onDescriptionChange(event.currentTarget.value)}`

## ProjectSkillCatalog.tsx

[Open source](../../../src/renderer/src/components/projects/ProjectSkillCatalog.tsx)

- [L21](../../../src/renderer/src/components/projects/ProjectSkillCatalog.tsx#L21) `control: '!rounded-lg !text-foreground hover:!bg-foreground/5',`
- [L150](../../../src/renderer/src/components/projects/ProjectSkillCatalog.tsx#L150) `Button ( )` `onClick {() => setFilter(value)}` `hover:!bg-foreground/10`
- [L185](../../../src/renderer/src/components/projects/ProjectSkillCatalog.tsx#L185) `TextInput "Search installed skills"` `onChange {(event) => setQuery(event.currentTarget.value)}`

## ProjectSkillPreset.tsx

[Open source](../../../src/renderer/src/components/projects/ProjectSkillPreset.tsx)

- [L42](../../../src/renderer/src/components/projects/ProjectSkillPreset.tsx#L42) ``Select {`${step.slot} skill`}`` `disabled {busy || !compatible.length}` `onChange {(value) => { if (value) onSelect(value) }}` `hover:!bg-foreground/10`
- [L210](../../../src/renderer/src/components/projects/ProjectSkillPreset.tsx#L210) `Select "Workflow preset"` `disabled {busy}` `onOptionSubmit {(value) => select(skillPresetNameSchema.parse(value))}` `hover:!bg-foreground/10`
- [L246](../../../src/renderer/src/components/projects/ProjectSkillPreset.tsx#L246) `PresetStep` `onSelect {(id) => select(step.slot, id)}`
- [L277](../../../src/renderer/src/components/projects/ProjectSkillPreset.tsx#L277) `window.api.conversations .request action: 'readPreset'`
- [L299](../../../src/renderer/src/components/projects/ProjectSkillPreset.tsx#L299) `window.api.conversations.request`
- [L328](../../../src/renderer/src/components/projects/ProjectSkillPreset.tsx#L328) `Button "Refresh installed skills"` `disabled {busy}` `onClick {refresh}` `hover:!bg-foreground/10`

## ProjectStandardsInput.tsx

[Open source](../../../src/renderer/src/components/projects/ProjectStandardsInput.tsx)

- [L10](../../../src/renderer/src/components/projects/ProjectStandardsInput.tsx#L10) `TextInput "Repository-relative file"` `onChange {(event) => setPath(event.currentTarget.value)}`
- [L18](../../../src/renderer/src/components/projects/ProjectStandardsInput.tsx#L18) `Button Add file` `disabled {!path.trim()}` `onClick {() => { add(path.trim()) setPath('') }}`
- [L51](../../../src/renderer/src/components/projects/ProjectStandardsInput.tsx#L51) ``ActionIcon {`Remove ${path}`}`` `onClick {() => onChange(files.filter((file) => file !== path))}`

## RepositoryCreationFields.tsx

[Open source](../../../src/renderer/src/components/projects/RepositoryCreationFields.tsx)

- [L16](../../../src/renderer/src/components/projects/RepositoryCreationFields.tsx#L16) `IconButton "Browse local repository folders"` `onClick {onBrowse}`
- [L38](../../../src/renderer/src/components/projects/RepositoryCreationFields.tsx#L38) `window.api.projects.selectRepository`
- [L49](../../../src/renderer/src/components/projects/RepositoryCreationFields.tsx#L49) `TextInput {createNew ? 'Repository location' : 'Local repository folder'}` `onChange {(event) => { setLocation(event.currentTarget.value) onLocationChange?.(event.currentTarget.value) }}`
- [L65](../../../src/renderer/src/components/projects/RepositoryCreationFields.tsx#L65) `DirectoryBrowseButton` `onBrowse {() => void browse()}`
- [L83](../../../src/renderer/src/components/projects/RepositoryCreationFields.tsx#L83) `TextInput "Repository name"` `onChange {(event) => { setCustomName(event.currentTarget.value) onNameChange?.(event.currentTarget.value) }}`
- [L117](../../../src/renderer/src/components/projects/RepositoryCreationFields.tsx#L117) `Checkbox "Create a new Git repository"` `onChange {(event) => { const checked = event.currentTarget.checked setCreateNew(checked) const location = checked ? reply.settings['projects.defaultRepos…`
- [L133](../../../src/renderer/src/components/projects/RepositoryCreationFields.tsx#L133) `RepositoryDirectoryInput` `onLocationChange {(location) => onDraftChange?.({ location })}`
- [L140](../../../src/renderer/src/components/projects/RepositoryCreationFields.tsx#L140) `RepositoryNameInput` `onNameChange {(customName) => onDraftChange?.({ customName })}`

## useProjects.ts

[Open source](../../../src/renderer/src/components/projects/useProjects.ts)

- [L53](../../../src/renderer/src/components/projects/useProjects.ts#L53) `window.api.projects.request`
- [L66](../../../src/renderer/src/components/projects/useProjects.ts#L66) `window.api.projects.onChanged`
- [L67](../../../src/renderer/src/components/projects/useProjects.ts#L67) `window.api.projects .request action: 'state'`
