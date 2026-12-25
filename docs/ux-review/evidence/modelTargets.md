# Interaction evidence · modelTargets

[Review guide](../README.md) · [File map](files.md)

Line links target the development snapshot. Each entry identifies a control, event binding, visual state or data request. Follow the line for surrounding conditions and full callbacks. Shared controls and their callers can both appear.

## ModelPicker.tsx

[Open source](../../../src/renderer/src/components/modelTargets/ModelPicker.tsx)

- [L70](../../../src/renderer/src/components/modelTargets/ModelPicker.tsx#L70) `Combobox.Option` `hover:!bg-foreground/10 hover:!bg-foreground/25`
- [L100](../../../src/renderer/src/components/modelTargets/ModelPicker.tsx#L100) `Combobox.Search "Search models"` `onChange {(event) => onSearch(event.currentTarget.value)}`
- [L128](../../../src/renderer/src/components/modelTargets/ModelPicker.tsx#L128) `Button` `onClick {onToggle}` `hover:!bg-foreground/10`
- [L174](../../../src/renderer/src/components/modelTargets/ModelPicker.tsx#L174) `ModelProviderHeader` `onToggle {onToggle}`
- [L217](../../../src/renderer/src/components/modelTargets/ModelPicker.tsx#L217) `ModelProviderGroup` `onToggle {() => { setCollapsedProviders((current) => current.includes(providerId) ? current.filter((id) => id !== providerId) …`
- [L257](../../../src/renderer/src/components/modelTargets/ModelPicker.tsx#L257) `ModelSearch` `onSearch {onSearch}`
- [L260](../../../src/renderer/src/components/modelTargets/ModelPicker.tsx#L260) `ModelProviderGroups` `onGroupToggle {onGroupToggle}`
- [L280](../../../src/renderer/src/components/modelTargets/ModelPicker.tsx#L280) `onClick`
- [L286](../../../src/renderer/src/components/modelTargets/ModelPicker.tsx#L286) `Button "Model Target"` `disabled {disabled}` `onClick {onClick}` `focus-visible:!ring-2 focus-visible:!ring-foreground-secondary/50 !cursor-not-allowed`
- [L323](../../../src/renderer/src/components/modelTargets/ModelPicker.tsx#L323) `Combobox` `readOnly {props.disabled}` `onOptionSubmit {props.onSubmit}`
- [L335](../../../src/renderer/src/components/modelTargets/ModelPicker.tsx#L335) `ModelTrigger` `onClick {() => props.store.toggleDropdown()}`
- [L336](../../../src/renderer/src/components/modelTargets/ModelPicker.tsx#L336) `ModelMenu` `onSearch {props.onSearch}` `onGroupToggle {onGroupToggle}`
- [L351](../../../src/renderer/src/components/modelTargets/ModelPicker.tsx#L351) `onDropdownOpen: () => { store.selectActiveOption() store.focusSearchInput() }`
- [L355](../../../src/renderer/src/components/modelTargets/ModelPicker.tsx#L355) `onDropdownClose: (source) => { store.resetSelectedOption() setSearch('') if (source === 'keyboard') store.focusTarget() }`
- [L369](../../../src/renderer/src/components/modelTargets/ModelPicker.tsx#L369) `const onSubmit = (value: string): void => {`
- [L381](../../../src/renderer/src/components/modelTargets/ModelPicker.tsx#L381) `ModelPickerContent` `onSubmit {onSubmit}` `onSearch {onSearch}`

## ModelTargetSelect.tsx

[Open source](../../../src/renderer/src/components/modelTargets/ModelTargetSelect.tsx)

- [L43](../../../src/renderer/src/components/modelTargets/ModelTargetSelect.tsx#L43) `ModelPicker {modelLabel}` `disabled {active || disabled}` `onSelect {onSelect}`
- [L62](../../../src/renderer/src/components/modelTargets/ModelTargetSelect.tsx#L62) `Select "Reasoning effort"` `disabled {active || disabled}` `onChange {(effort) => selected && onSelect({ ...selected, effort: effort === defaultEffortValue ? null : effort }) }`

## conversationSelectAppearance.ts

[Open source](../../../src/renderer/src/components/modelTargets/conversationSelectAppearance.ts)

- [L2](../../../src/renderer/src/components/modelTargets/conversationSelectAppearance.ts#L2) `'aria-expanded:!bg-background aria-expanded:!font-semibold aria-expanded:!ring-0 aria-expanded:!ring-foreground-secondary/50 aria-expanded:focus-visible:!ring-0'`
- [L7](../../../src/renderer/src/components/modelTargets/conversationSelectAppearance.ts#L7) ``input: `!rounded-lg !border-transparent !bg-transparent !font-normal !text-foreground ${conversationSelectOpenClassName} focus-visible:!ring-2 focus-visible:!ring-foregro``
- [L10](../../../src/renderer/src/components/modelTargets/conversationSelectAppearance.ts#L10) `'!rounded-md !text-foreground hover:!bg-foreground/10 data-[combobox-selected]:!bg-foreground/10 data-[checked]:!bg-foreground/20'`

## useProviderStatuses.ts

[Open source](../../../src/renderer/src/components/modelTargets/useProviderStatuses.ts)

- [L11](../../../src/renderer/src/components/modelTargets/useProviderStatuses.ts#L11) `window.api.providers.onChanged`
- [L12](../../../src/renderer/src/components/modelTargets/useProviderStatuses.ts#L12) `window.api.providers.request action: 'state'`
- [L15](../../../src/renderer/src/components/modelTargets/useProviderStatuses.ts#L15) `window.api.providers.request`
