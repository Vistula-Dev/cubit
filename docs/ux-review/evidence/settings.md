# Interaction evidence · settings

[Review guide](../README.md) · [File map](files.md)

Line links target the development snapshot. Each entry identifies a control, event binding, visual state or data request. Follow the line for surrounding conditions and full callbacks. Shared controls and their callers can both appear.

## AppUpdateButton.tsx

[Open source](../../../src/renderer/src/components/settings/AppUpdateButton.tsx)

- [L11](../../../src/renderer/src/components/settings/AppUpdateButton.tsx#L11) `IconButton {label}` `onClick {() => void request('install')}`

## FontPreference.tsx

[Open source](../../../src/renderer/src/components/settings/FontPreference.tsx)

- [L22](../../../src/renderer/src/components/settings/FontPreference.tsx#L22) `Autocomplete {label}` `onFocus {() => setFiltering(false)}` `onClick {() => setFiltering(false)}` `onChange {(text) => { setFiltering(true) onChange(text) }}`

## ModelRecommendationModal.tsx

[Open source](../../../src/renderer/src/components/settings/ModelRecommendationModal.tsx)

- [L62](../../../src/renderer/src/components/settings/ModelRecommendationModal.tsx#L62) `Modal "Recommended models"` `onClose {onClose}`
- [L76](../../../src/renderer/src/components/settings/ModelRecommendationModal.tsx#L76) `Button Not now` `onClick {onClose}`
- [L79](../../../src/renderer/src/components/settings/ModelRecommendationModal.tsx#L79) `Button Apply` `disabled {!Object.keys(targets).length}` `onClick {onApply}`

## ModelRecommendationPrompt.tsx

[Open source](../../../src/renderer/src/components/settings/ModelRecommendationPrompt.tsx)

- [L43](../../../src/renderer/src/components/settings/ModelRecommendationPrompt.tsx#L43) `ModelRecommendationModal` `onApply {() => close(true)}` `onClose {() => close(false)}`

## PreferenceControl.tsx

[Open source](../../../src/renderer/src/components/settings/PreferenceControl.tsx)

- [L38](../../../src/renderer/src/components/settings/PreferenceControl.tsx#L38) `ModelTargetSelect` `disabled {false}` `onSelect {onChange}`
- [L68](../../../src/renderer/src/components/settings/PreferenceControl.tsx#L68) `FontPreference {field.label}` `onChange {onChange}`
- [L77](../../../src/renderer/src/components/settings/PreferenceControl.tsx#L77) `StageModelPreference` `onChange {onChange}`
- [L87](../../../src/renderer/src/components/settings/PreferenceControl.tsx#L87) `SettingSwitch {field.label}` `onChange {onChange}`
- [L91](../../../src/renderer/src/components/settings/PreferenceControl.tsx#L91) `NumberInput` `onChange {(next) => { if (typeof next === 'number') onChange(next) }}`
- [L105](../../../src/renderer/src/components/settings/PreferenceControl.tsx#L105) `Select` `onChange {(next) => { if (next) onChange(next) }}`
- [L118](../../../src/renderer/src/components/settings/PreferenceControl.tsx#L118) `TextInput` `onChange {(event) => onChange(event.currentTarget.value)}`
- [L139](../../../src/renderer/src/components/settings/PreferenceControl.tsx#L139) `FieldHeader {field.label}` `onReset {onReset}`
- [L163](../../../src/renderer/src/components/settings/PreferenceControl.tsx#L163) `Box` `disabled {saving}`
- [L168](../../../src/renderer/src/components/settings/PreferenceControl.tsx#L168) `PreferenceHeader` `onReset {() => onChange(defaultSettings[field.key])}`
- [L174](../../../src/renderer/src/components/settings/PreferenceControl.tsx#L174) `PreferenceInput` `onChange {onChange}`

## ProviderSettings.tsx

[Open source](../../../src/renderer/src/components/settings/ProviderSettings.tsx)

- [L45](../../../src/renderer/src/components/settings/ProviderSettings.tsx#L45) `'!border-foreground-secondary/30 !bg-background !text-foreground hover:!bg-foreground-secondary/10'`
- [L142](../../../src/renderer/src/components/settings/ProviderSettings.tsx#L142) `details`
- [L143](../../../src/renderer/src/components/settings/ProviderSettings.tsx#L143) `summary` `cursor-pointer`
- [L169](../../../src/renderer/src/components/settings/ProviderSettings.tsx#L169) `TextInput {providerHomeDescriptions[status.id]}` `onChange {(event) => setDraft({ ...draft, home: event.currentTarget.value })}`
- [L177](../../../src/renderer/src/components/settings/ProviderSettings.tsx#L177) `Button Choose` `disabled {status.busy}` `onClick {() => void send({ action: 'selectHome', id: status.id })}`
- [L195](../../../src/renderer/src/components/settings/ProviderSettings.tsx#L195) `Switch "Enabled"` `onChange {(event) => setDraft({ ...draft, enabled: event.currentTarget.checked })}`
- [L216](../../../src/renderer/src/components/settings/ProviderSettings.tsx#L216) `TextInput "Executable path"` `onChange {(event) => setDraft({ ...draft, executable: event.currentTarget.value })}`
- [L225](../../../src/renderer/src/components/settings/ProviderSettings.tsx#L225) `Button Choose executable` `disabled {status.busy}` `onClick {() => void send({ action: 'selectExecutable', id: status.id })}`
- [L234](../../../src/renderer/src/components/settings/ProviderSettings.tsx#L234) `Button Discover` `disabled {status.busy}` `onClick {() => void send({ action: 'discover', id: status.id })}`
- [L253](../../../src/renderer/src/components/settings/ProviderSettings.tsx#L253) `Select "Default model"` `onChange {(value) => setDraft({ ...draft, model: value ?? '', effort: '' })}`
- [L262](../../../src/renderer/src/components/settings/ProviderSettings.tsx#L262) `Select "Reasoning effort"` `disabled {!model?.efforts?.length}` `onChange {(value) => setDraft({ ...draft, effort: value ?? '' })}`
- [L288](../../../src/renderer/src/components/settings/ProviderSettings.tsx#L288) `form` `onSubmit {(event) => { event.preventDefault() void send({ action: 'configure', id: status.id, config: draft }) }}`
- [L301](../../../src/renderer/src/components/settings/ProviderSettings.tsx#L301) `Button Save settings` `disabled {status.busy || JSON.stringify(draft) === JSON.stringify(status.config)}`
- [L308](../../../src/renderer/src/components/settings/ProviderSettings.tsx#L308) `Button Reset provider settings` `disabled {status.busy}` `onClick {() => void send({ action: 'configure', id: status.id, config: defaultProviderConfig() }) …`
- [L343](../../../src/renderer/src/components/settings/ProviderSettings.tsx#L343) `Button Import API key` `disabled {status.busy || !status.secureStorage}` `onClick {() => void send({ action: 'importCredential', id: status.id })}`
- [L351](../../../src/renderer/src/components/settings/ProviderSettings.tsx#L351) `Button Remove saved key` `disabled {status.busy || !status.hasCredential}` `onClick {() => void send({ action: 'clearCredential', id: status.id })}`
- [L367](../../../src/renderer/src/components/settings/ProviderSettings.tsx#L367) `Button` `disabled {!status.config.enabled || status.busy}` `onClick {() => void send({ action: 'refresh', id: status.id })}`
- [L376](../../../src/renderer/src/components/settings/ProviderSettings.tsx#L376) `Button Start / connect` `disabled {!status.config.enabled || status.busy}` `onClick {() => void send({ action: 'start', id: status.id })}`
- [L385](../../../src/renderer/src/components/settings/ProviderSettings.tsx#L385) `Button` `disabled {!status.busy && !status.running && status.connection === 'stopped'}` `onClick {() => void send({ action: 'stop', id: status.id })}`
- [L394](../../../src/renderer/src/components/settings/ProviderSettings.tsx#L394) `Button` `disabled {!status.update || status.busy}` `onClick {() => void send({ action: 'update', id: status.id })}`
- [L467](../../../src/renderer/src/components/settings/ProviderSettings.tsx#L467) `Tabs` `onChange {setSelected}`

## RecommendedModelsAction.tsx

[Open source](../../../src/renderer/src/components/settings/RecommendedModelsAction.tsx)

- [L28](../../../src/renderer/src/components/settings/RecommendedModelsAction.tsx#L28) `FieldAction "Use recommended models"` `disabled {!recommendation || draft.saving}` `onClick {() => setOpened(true)}`
- [L35](../../../src/renderer/src/components/settings/RecommendedModelsAction.tsx#L35) `ModelRecommendationModal` `onApply {() => { for (const [step, target] of Object.entries(targets)) draft.change(step as keyof typeof targets, target) setOpened(false) }}` `onClose {() => setOpened(false)}`

## SettingsContent.tsx

[Open source](../../../src/renderer/src/components/settings/SettingsContent.tsx)

- [L87](../../../src/renderer/src/components/settings/SettingsContent.tsx#L87) `PreferenceControl` `onChange {(value) => draft.change(field.key, value)}`
- [L151](../../../src/renderer/src/components/settings/SettingsContent.tsx#L151) `Button Save` `disabled {!draft.dirty || !draft.valid || draft.saving}` `loading {draft.saving}` `onClick {() => void draft.save()}`
- [L198](../../../src/renderer/src/components/settings/SettingsContent.tsx#L198) `window.addEventListener 'open-diagnostics-settings'`
- [L201](../../../src/renderer/src/components/settings/SettingsContent.tsx#L201) `onChange: select`
- [L217](../../../src/renderer/src/components/settings/SettingsContent.tsx#L217) `Tabs` `onChange {tab.onChange}`
- [L266](../../../src/renderer/src/components/settings/SettingsContent.tsx#L266) `Button Open Settings JSON` `onClick {() => void request({ action: 'openFile' })}` `hover:!bg-background-secondary hover:!text-foreground`
- [L277](../../../src/renderer/src/components/settings/SettingsContent.tsx#L277) `TextInput "Search settings"` `onChange {(event) => props.onSearch(event.currentTarget.value)}`
- [L308](../../../src/renderer/src/components/settings/SettingsContent.tsx#L308) `Box` `disabled {resetting}`
- [L309](../../../src/renderer/src/components/settings/SettingsContent.tsx#L309) `DeleteConfirmationControl "Reset all saved data"` `onDelete {() => void reset()}`
- [L343](../../../src/renderer/src/components/settings/SettingsContent.tsx#L343) `Button Cancel` `disabled {draft.saving}` `onClick {onCancel}`
- [L346](../../../src/renderer/src/components/settings/SettingsContent.tsx#L346) `Button Discard` `disabled {draft.saving}` `onClick {onClose}`
- [L349](../../../src/renderer/src/components/settings/SettingsContent.tsx#L349) `Button Save` `disabled {!draft.valid || draft.saving}` `loading {draft.saving}` `onClick {() => void draft.save().then((saved) => { if (saved) onClose() }) }`
- [L373](../../../src/renderer/src/components/settings/SettingsContent.tsx#L373) `Modal "Unsaved settings"` `onClose {onCancel}` `closeOnEscape {!draft.saving}` `closeOnClickOutside {!draft.saving}`
- [L384](../../../src/renderer/src/components/settings/SettingsContent.tsx#L384) `ConfirmationActions` `onCancel {onCancel}` `onClose {onClose}`
- [L400](../../../src/renderer/src/components/settings/SettingsContent.tsx#L400) `Modal "Settings"` `onClose {close}`
- [L410](../../../src/renderer/src/components/settings/SettingsContent.tsx#L410) `UnsavedConfirmation` `onCancel {() => setConfirmClose(false)}` `onClose {props.onClose}`

## SettingsDialog.tsx

[Open source](../../../src/renderer/src/components/settings/SettingsDialog.tsx)

- [L25](../../../src/renderer/src/components/settings/SettingsDialog.tsx#L25) `window.addEventListener 'open-provider-settings'`
- [L30](../../../src/renderer/src/components/settings/SettingsDialog.tsx#L30) `window.addEventListener 'open-diagnostics-settings'`
- [L48](../../../src/renderer/src/components/settings/SettingsDialog.tsx#L48) `window.addEventListener 'keydown'`
- [L67](../../../src/renderer/src/components/settings/SettingsDialog.tsx#L67) `IconButton "Settings"` `onClick {dialog.open}`
- [L76](../../../src/renderer/src/components/settings/SettingsDialog.tsx#L76) `SettingsDialogContent` `onClose {dialog.close}`

## SettingsDialogContent.tsx

[Open source](../../../src/renderer/src/components/settings/SettingsDialogContent.tsx)

- [L19](../../../src/renderer/src/components/settings/SettingsDialogContent.tsx#L19) `SettingsContent` `onClose {onClose}` `onSearch {setSearch}`

## SettingsJson.tsx

[Open source](../../../src/renderer/src/components/settings/SettingsJson.tsx)

- [L27](../../../src/renderer/src/components/settings/SettingsJson.tsx#L27) `Button Save JSON` `disabled {saving || draft.text === reply.text || draft.expectedText !== reply.text}` `onClick {onSave}`
- [L34](../../../src/renderer/src/components/settings/SettingsJson.tsx#L34) `Button Reload JSON` `disabled {saving}` `onClick {() => void request({ action: 'state' }).then((next) => setDraft({ text: next.text, expectedText: next.text }) ) }`
- [L66](../../../src/renderer/src/components/settings/SettingsJson.tsx#L66) `Textarea "Settings JSON"` `disabled {saving}` `onChange {(event) => setDraft({ ...draft, text: event.currentTarget.value })}`
- [L82](../../../src/renderer/src/components/settings/SettingsJson.tsx#L82) `JsonActions` `onSave {onSave}`
- [L104](../../../src/renderer/src/components/settings/SettingsJson.tsx#L104) `JsonEditor` `onSave {() => void save()}`

## UpdatesContent.tsx

[Open source](../../../src/renderer/src/components/settings/UpdatesContent.tsx)

- [L53](../../../src/renderer/src/components/settings/UpdatesContent.tsx#L53) `Button Check for updates` `disabled {state?.status !== 'idle' && state?.status !== 'error'}` `onClick {() => void request('check')}`
- [L62](../../../src/renderer/src/components/settings/UpdatesContent.tsx#L62) `Button Restart to update` `disabled {state?.status !== 'downloaded'}` `onClick {() => void request('install')}`
- [L91](../../../src/renderer/src/components/settings/UpdatesContent.tsx#L91) `Button` `disabled {!update || status.busy}` `onClick {() => void send({ action: 'update', id: status.id })}`
- [L134](../../../src/renderer/src/components/settings/UpdatesContent.tsx#L134) `Button Update all` `disabled {!outdated.length}` `onClick {() => void Promise.all(outdated.map(({ id }) => send({ action: 'update', id })))}`

## UsageLimit.tsx

[Open source](../../../src/renderer/src/components/settings/UsageLimit.tsx)

- [L22](../../../src/renderer/src/components/settings/UsageLimit.tsx#L22) `Tooltip {detail}`

## UsagePanel.tsx

[Open source](../../../src/renderer/src/components/settings/UsagePanel.tsx)

- [L67](../../../src/renderer/src/components/settings/UsagePanel.tsx#L67) `IconButton "Refresh usage"` `loading {refreshing}` `onClick {refresh}`

## useAppUpdate.ts

[Open source](../../../src/renderer/src/components/settings/useAppUpdate.ts)

- [L18](../../../src/renderer/src/components/settings/useAppUpdate.ts#L18) `window.api.appUpdates.request`
- [L28](../../../src/renderer/src/components/settings/useAppUpdate.ts#L28) `window.api.appUpdates.onState`
