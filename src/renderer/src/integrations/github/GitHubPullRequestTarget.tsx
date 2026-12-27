import { Combobox, ScrollArea, Text, useCombobox } from '@mantine/core'
import { ArrowRightIcon, CaretDownIcon, GitBranchIcon } from '@phosphor-icons/react'
import { useState } from 'react'
import type { GitHubPreview } from '../../../../shared/integrations/github/contracts'
import { inputClasses } from '../../components/controlClasses'

function TargetSelector({
  targets,
  target,
  onChange
}: {
  targets: string[]
  target: string
  onChange: (value: string) => void
}): React.JSX.Element {
  const [search, setSearch] = useState('')
  const store = useCombobox({
    onDropdownOpen: () => store.focusSearchInput(),
    onDropdownClose: () => {
      store.resetSelectedOption()
      setSearch('')
    }
  })
  const options = targets.filter((branch) => branch.toLowerCase().includes(search.toLowerCase()))
  return (
    <Combobox
      store={store}
      onOptionSubmit={(value) => {
        onChange(value)
        store.closeDropdown()
        store.focusTarget()
      }}
      classNames={inputClasses}
    >
      <Combobox.Target targetType="button" withExpandedAttribute>
        <button
          type="button"
          aria-label="Pull request target branch"
          onClick={() => store.toggleDropdown()}
          className="flex min-h-9 w-full items-center gap-2 rounded border border-foreground-secondary/40 bg-background px-3 py-1 text-left text-sm text-foreground"
        >
          <span className="min-w-0 flex-1 break-all">{target}</span>
          <CaretDownIcon className="shrink-0" size={14} aria-hidden="true" />
        </button>
      </Combobox.Target>
      <Combobox.Dropdown>
        <Combobox.Search
          aria-label="Search target branches"
          value={search}
          onChange={(event) => {
            setSearch(event.currentTarget.value)
            store.resetSelectedOption()
          }}
          classNames={inputClasses}
        />
        <ScrollArea.Autosize mah={240}>
          <Combobox.Options>
            {options.map((branch) => (
              <Combobox.Option
                key={branch}
                value={branch}
                active={branch === target}
                className="!whitespace-normal !break-all !text-foreground"
              >
                {branch}
              </Combobox.Option>
            ))}
            {!options.length && <Combobox.Empty>No branches found</Combobox.Empty>}
          </Combobox.Options>
        </ScrollArea.Autosize>
      </Combobox.Dropdown>
    </Combobox>
  )
}

export function GitHubPullRequestTarget({
  preview,
  targets
}: {
  preview: GitHubPreview
  targets: string[]
}): React.JSX.Element {
  const [selection, setSelection] = useState<string | null>(null)
  const preferred = [
    selection,
    preview.defaultTargetBranch,
    preview.approval.binding.baseBranch
  ].find((value) => value && targets.includes(value))
  const target = preferred ?? targets[0]
  return (
    <div className="flex flex-wrap items-center gap-y-1">
      <div className="flex min-w-0 max-w-full items-center gap-2">
        <GitBranchIcon className="shrink-0" size={18} aria-hidden="true" />
        <Text size="sm" className="min-w-0 break-all">
          {preview.approval.branch}
        </Text>
        <ArrowRightIcon className="shrink-0" size={18} aria-label="into" />
      </div>
      <div className="ml-2 flex max-w-[calc(100%-0.5rem)] items-center gap-2">
        <GitBranchIcon className="shrink-0" size={18} aria-hidden="true" />
        {targets.length === 1 ? (
          <Text size="sm" className="min-w-0 break-all">
            {target}
          </Text>
        ) : (
          <TargetSelector targets={targets} target={target} onChange={setSelection} />
        )}
      </div>
      <input type="hidden" name="baseBranch" value={target} />
    </div>
  )
}
