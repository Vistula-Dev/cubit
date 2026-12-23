import type { AvailableModelTarget, ConversationModelTarget } from '../../../../shared/modelTargets'
import { providerIdSchema } from '../../../../shared/providers'
import { z } from 'zod'
import {
  Button,
  Combobox,
  Group,
  ScrollArea,
  Stack,
  Text,
  useCombobox,
  type ComboboxStore
} from '@mantine/core'
import {
  CaretDownIcon,
  CaretRightIcon,
  CheckIcon,
  AsteriskIcon,
  CpuIcon,
  GoogleLogoIcon,
  MagnifyingGlassIcon,
  OpenAiLogoIcon,
  type Icon
} from '@phosphor-icons/react'
import { memo, useCallback, useState } from 'react'
import {
  isHostedProvider,
  providerIds,
  providerNames,
  type ProviderId
} from '../../../../shared/providers'
import { modelTargetName } from './modelTargetName'
import { useSavedState } from '../../utils/useSavedState'
import { conversationSelectOpenClassName } from './conversationSelectAppearance'
import { OpenCodeIcon } from './OpenCodeIcon'

const savedProvidersSchema = z.array(providerIdSchema)

interface ModelPickerProps {
  disabled: boolean
  id: string
  label: string
  showLabels: boolean
  selected: ConversationModelTarget | null | undefined
  targets: AvailableModelTarget[]
  onSelect: (target: ConversationModelTarget) => void
}

// Phosphor icons and the OpenCode mark share these props.
const providerIcons: Record<ProviderId, Icon | typeof OpenCodeIcon> = {
  codex: OpenAiLogoIcon,
  claude: AsteriskIcon,
  antigravity: GoogleLogoIcon,
  opencode: OpenCodeIcon,
  ollama: CpuIcon,
  lmstudio: CpuIcon
}

function targetValue(target: Pick<ConversationModelTarget, 'providerId' | 'modelId'>): string {
  return `${target.providerId}:${target.modelId}`
}

// Only hosted runtimes carry a brand mark on the closed picker.
function selectedIcon(target: ConversationModelTarget | null | undefined): React.ReactNode {
  if (!target || !isHostedProvider(target.providerId)) return undefined
  const Icon = providerIcons[target.providerId]
  return <Icon size={18} />
}

function ModelOption({
  target,
  selected
}: {
  target: AvailableModelTarget
  selected: boolean
}): React.JSX.Element {
  const Icon = providerIcons[target.providerId]
  return (
    <Combobox.Option
      value={targetValue(target)}
      active={selected}
      data-current={selected || undefined}
      className="!rounded-lg !border !border-transparent !bg-transparent !p-3 !text-foreground hover:!bg-foreground/10 data-[combobox-selected]:!bg-foreground/10 data-[current]:!border-foreground-secondary/40 data-[current]:!bg-foreground/20 data-[current]:hover:!bg-foreground/25"
    >
      <Group justify="space-between" wrap="nowrap">
        <Stack gap={4} className="min-w-0">
          <Text fw={600} size="sm" truncate>
            {modelTargetName(target)}
          </Text>
          <Group gap={6} className="!text-foreground-secondary">
            <Icon size={16} />
            <Text size="xs">{providerNames[target.providerId]}</Text>
          </Group>
        </Stack>
        {selected && <CheckIcon aria-label="Selected model" className="shrink-0" size={18} />}
      </Group>
    </Combobox.Option>
  )
}

function ModelSearch({
  search,
  onSearch
}: {
  search: string
  onSearch: (value: string) => void
}): React.JSX.Element {
  return (
    <Combobox.Search
      aria-label="Search models"
      placeholder="Search models…"
      value={search}
      onChange={(event) => onSearch(event.currentTarget.value)}
      leftSection={<MagnifyingGlassIcon size={18} />}
      classNames={{
        input:
          '!border-0 !border-b !border-foreground-secondary/30 !bg-transparent !text-foreground placeholder:!text-foreground-secondary',
        section: '!text-foreground-secondary'
      }}
    />
  )
}

function ModelProviderHeader({
  providerId,
  count,
  collapsed,
  onToggle
}: {
  providerId: ProviderId
  count: number
  collapsed: boolean
  onToggle: () => void
}): React.JSX.Element {
  const Icon = providerIcons[providerId]
  return (
    <Button
      fullWidth
      variant="subtle"
      aria-expanded={!collapsed}
      onClick={onToggle}
      className="!h-auto !rounded-md !bg-background-secondary !px-3 !py-2 !text-foreground hover:!bg-foreground/10"
      classNames={{ inner: '!justify-between', label: '!w-full' }}
    >
      <Group justify="space-between" wrap="nowrap" className="w-full">
        <Group gap="xs" wrap="nowrap">
          {collapsed ? (
            <CaretRightIcon aria-hidden size={14} />
          ) : (
            <CaretDownIcon aria-hidden size={14} />
          )}
          <Icon aria-hidden size={18} />
          <Text component="span" size="sm" fw={700}>
            {providerNames[providerId]}
          </Text>
        </Group>
        <Text aria-hidden component="span" size="xs" className="!text-foreground-secondary">
          {count} {count === 1 ? 'model' : 'models'}
        </Text>
      </Group>
    </Button>
  )
}

function ModelProviderGroup({
  providerId,
  targets,
  selected,
  collapsed,
  onToggle
}: {
  providerId: ProviderId
  targets: AvailableModelTarget[]
  selected: ModelPickerProps['selected']
  collapsed: boolean
  onToggle: () => void
}): React.JSX.Element | null {
  const models = targets.filter((target) => target.providerId === providerId)
  if (!models.length) return null
  return (
    <Combobox.Group
      label={
        <ModelProviderHeader
          providerId={providerId}
          count={models.length}
          collapsed={collapsed}
          onToggle={onToggle}
        />
      }
      role="group"
      aria-label={providerNames[providerId]}
      classNames={{
        group: '!block',
        groupLabel: '!mb-1 !mt-3 !block !p-0 !text-sm !font-semibold !text-foreground after:!hidden'
      }}
    >
      {!collapsed &&
        models.map((target) => (
          <ModelOption
            key={targetValue(target)}
            target={target}
            selected={!!selected && targetValue(target) === targetValue(selected)}
          />
        ))}
    </Combobox.Group>
  )
}

function ModelProviderGroups({
  targets,
  selected,
  onGroupToggle
}: {
  targets: AvailableModelTarget[]
  selected: ModelPickerProps['selected']
  onGroupToggle: () => void
}): React.JSX.Element {
  const [collapsedProviders, setCollapsedProviders] = useSavedState(
    'model-picker-collapsed-providers',
    savedProvidersSchema,
    []
  )
  return (
    <>
      {providerIds.map((providerId) => (
        <ModelProviderGroup
          key={providerId}
          providerId={providerId}
          targets={targets}
          selected={selected}
          collapsed={collapsedProviders.includes(providerId)}
          onToggle={() => {
            setCollapsedProviders((current) =>
              current.includes(providerId)
                ? current.filter((id) => id !== providerId)
                : [...current, providerId]
            )
            onGroupToggle()
          }}
        />
      ))}
    </>
  )
}

const ModelMenu = memo(function ModelMenu({
  targets,
  selected,
  search,
  onSearch,
  onGroupToggle
}: {
  targets: AvailableModelTarget[]
  selected: ModelPickerProps['selected']
  search: string
  onSearch: (value: string) => void
  onGroupToggle: () => void
}): React.JSX.Element {
  const options = targets.filter((target) =>
    `${target.name} ${providerNames[target.providerId]}`
      .toLowerCase()
      .includes(search.trim().toLowerCase())
  )
  return (
    <Combobox.Dropdown>
      <ModelSearch search={search} onSearch={onSearch} />
      <ScrollArea.Autosize mah={320} type="auto">
        <Combobox.Options aria-label="Models" className="!p-2">
          <ModelProviderGroups
            targets={options}
            selected={selected}
            onGroupToggle={onGroupToggle}
          />
          {!options.length && (
            <Combobox.Empty className="!text-foreground-secondary">No models found</Combobox.Empty>
          )}
        </Combobox.Options>
      </ScrollArea.Autosize>
    </Combobox.Dropdown>
  )
})

function ModelTrigger({
  disabled,
  id,
  label,
  showLabels,
  selected,
  onClick
}: Pick<ModelPickerProps, 'disabled' | 'id' | 'label' | 'showLabels' | 'selected'> & {
  onClick: () => void
}): React.JSX.Element {
  return (
    <Combobox.Target targetType="button" withExpandedAttribute>
      <Button
        id={id}
        aria-label="Model Target"
        disabled={disabled}
        onClick={onClick}
        leftSection={selectedIcon(selected)}
        rightSection={<CaretDownIcon size={14} />}
        className={`!rounded-lg !border-0 !bg-transparent !px-3 !font-normal !text-foreground ${conversationSelectOpenClassName} focus-visible:!ring-2 focus-visible:!ring-foreground-secondary/50 disabled:!cursor-not-allowed disabled:!opacity-50`}
        style={{
          width: showLabels ? '100%' : undefined,
          maxWidth: 'min(30rem, calc(100vw - 2rem))'
        }}
      >
        <span className="truncate">{label}</span>
      </Button>
    </Combobox.Target>
  )
}

interface ModelPickerContentProps extends ModelPickerProps {
  store: ComboboxStore
  search: string
  onSearch: (value: string) => void
  onSubmit: (value: string) => void
}

function ModelPickerContent(props: ModelPickerContentProps): React.JSX.Element {
  const resetSelectedOption = props.store.resetSelectedOption
  const onGroupToggle = useCallback(() => resetSelectedOption(), [resetSelectedOption])

  return (
    <Stack gap={4} className={props.showLabels ? 'flex-1' : undefined}>
      {props.showLabels && (
        <Text component="label" htmlFor={props.id} size="sm" fw={500}>
          Model target
        </Text>
      )}
      <Combobox
        store={props.store}
        readOnly={props.disabled}
        position="bottom-start"
        width="min(28rem, calc(100vw - 2rem))"
        offset={6}
        onOptionSubmit={props.onSubmit}
        classNames={{
          dropdown: '!rounded-xl !border !border-foreground-secondary/30 !bg-background !p-1'
        }}
        styles={{ dropdown: { boxShadow: '0 12px 36px var(--color-background)' } }}
      >
        <ModelTrigger {...props} onClick={() => props.store.toggleDropdown()} />
        <ModelMenu
          targets={props.targets}
          selected={props.selected}
          search={props.search}
          onSearch={props.onSearch}
          onGroupToggle={onGroupToggle}
        />
      </Combobox>
    </Stack>
  )
}

export function ModelPicker(props: ModelPickerProps): React.JSX.Element {
  const [search, setSearch] = useState('')
  const store = useCombobox({
    onDropdownOpen: () => {
      store.selectActiveOption()
      store.focusSearchInput()
    },
    onDropdownClose: (source) => {
      store.resetSelectedOption()
      setSearch('')
      if (source === 'keyboard') store.focusTarget()
    }
  })
  const resetSelectedOption = store.resetSelectedOption
  const onSearch = useCallback(
    (value: string): void => {
      setSearch(value)
      resetSelectedOption()
    },
    [resetSelectedOption]
  )
  const onSubmit = (value: string): void => {
    const target = props.targets.find((target) => targetValue(target) === value)
    if (target && (!props.selected || targetValue(props.selected) !== value))
      props.onSelect({
        providerId: target.providerId,
        modelId: target.modelId,
        effort: target.defaultEffort
      })
    store.closeDropdown()
    store.focusTarget()
  }
  return (
    <ModelPickerContent
      {...props}
      store={store}
      search={search}
      onSubmit={onSubmit}
      onSearch={onSearch}
    />
  )
}
