import { Button, Group, Popover, ScrollArea, Stack, Text } from '@mantine/core'
import { LightningIcon } from '@phosphor-icons/react'
import type { Editor } from '@tiptap/react'
import { useCallback, useEffect, useId, useMemo, useState } from 'react'
import type { ConversationSkill } from '../../../../shared/conversations'
import { searchSkills, skillTrigger, type SkillTrigger } from './skillSearch'
import { useConversationSkills, type SkillContext } from './useConversationSkills'

interface SkillAutocomplete {
  opened: boolean
  options: ConversationSkill[]
  index: number
  select: (skill: ConversationSkill) => void
  setActiveName: (name: string) => void
}

function useSkillAutocomplete(
  editor: Editor,
  skills: ConversationSkill[],
  disabled: boolean
): SkillAutocomplete {
  const [trigger, setTrigger] = useState<SkillTrigger | null>(null)
  const [activeName, setActiveName] = useState<string | null>(null)
  const [dismissed, setDismissed] = useState(false)
  useEffect(() => {
    const update = (): void => {
      setTrigger(editor.isFocused ? skillTrigger(editor) : null)
      setActiveName(null)
      setDismissed(false)
    }
    editor.on('update', update).on('selectionUpdate', update).on('focus', update).on('blur', update)
    update()
    return () => {
      editor
        .off('update', update)
        .off('selectionUpdate', update)
        .off('focus', update)
        .off('blur', update)
    }
  }, [editor])
  const opened = !!trigger && !dismissed && !disabled
  const options = useMemo(
    () => (opened ? searchSkills(skills, trigger!.query) : []),
    [opened, skills, trigger]
  )
  const foundIndex = options.findIndex(({ id }) => id === activeName)
  const index = foundIndex < 0 ? 0 : foundIndex
  const select = useCallback(
    (skill: ConversationSkill): void => {
      if (!trigger) return
      editor
        .chain()
        .focus()
        .insertContentAt({ from: trigger.from, to: trigger.to }, [
          {
            type: 'skillMention',
            attrs: { name: skill.name, id: skill.id, scope: skill.scope, path: skill.path }
          },
          { type: 'text', text: ' ' }
        ])
        .run()
    },
    [editor, trigger]
  )
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (
        !opened ||
        event.isComposing ||
        !['ArrowDown', 'ArrowUp', 'Enter', 'Tab', 'Escape'].includes(event.key)
      )
        return
      event.preventDefault()
      event.stopImmediatePropagation()
      if (event.key === 'Escape') setDismissed(true)
      else if (event.key === 'Enter' || event.key === 'Tab') {
        if (options[index]) select(options[index])
      } else if (options.length) {
        setActiveName(
          options[(index + (event.key === 'ArrowDown' ? 1 : -1) + options.length) % options.length]
            .id
        )
      }
    }
    const element = editor.view.dom
    element.addEventListener('keydown', onKeyDown, true)
    return () => element.removeEventListener('keydown', onKeyDown, true)
  }, [editor, opened, options, index, select])
  return { opened, options, index, select, setActiveName }
}

function SkillOption({
  skill,
  active,
  id,
  onSelect,
  onHighlight
}: {
  skill: ConversationSkill
  active: boolean
  id: string
  onSelect: () => void
  onHighlight: () => void
}): React.JSX.Element {
  useEffect(() => {
    if (active) document.getElementById(id)?.scrollIntoView({ block: 'nearest' })
  }, [active, id])
  return (
    <Button
      id={id}
      role="option"
      aria-selected={active}
      title={skill.path}
      tabIndex={-1}
      fullWidth
      variant="subtle"
      onMouseDown={(event) => event.preventDefault()}
      onMouseEnter={onHighlight}
      onClick={onSelect}
      className={`!h-auto !min-w-0 !max-w-full !justify-start !rounded-lg !px-3 !py-2 !text-foreground ${active ? '!bg-foreground/15' : '!bg-transparent hover:!bg-foreground/10'}`}
      classNames={{ inner: '!min-w-0', label: '!min-w-0 !flex-1 !text-left' }}
    >
      <Group gap="xs" wrap="nowrap" className="w-full min-w-0">
        <LightningIcon aria-hidden size={18} className="shrink-0" />
        <Stack gap={2} className="min-w-0 flex-1">
          <Text size="sm" fw={600} truncate>
            ${skill.name} · {skill.scope} · {skill.id.slice(0, 8)}
          </Text>
          <Text size="xs" fw={400} className="!text-foreground-secondary" truncate>
            {skill.description}
          </Text>
        </Stack>
      </Group>
    </Button>
  )
}

function SkillMenuContent({
  menu,
  catalog,
  id
}: {
  menu: ReturnType<typeof useSkillAutocomplete>
  catalog: ReturnType<typeof useConversationSkills>
  id: string
}): React.JSX.Element {
  return (
    <>
      <Group justify="space-between" px="xs" pb="xs">
        <Text size="xs" fw={600}>
          Skills
        </Text>
        <Text size="xs" className="!text-foreground-secondary">
          ↑ ↓ navigate · Enter / Tab select
        </Text>
      </Group>
      <ScrollArea.Autosize mah={260} classNames={{ content: '!block !w-full !min-w-0' }}>
        <div id={id} role="listbox" aria-label="Skills" aria-busy={catalog.loading}>
          {menu.options.map((skill, index) => (
            <SkillOption
              key={skill.id}
              id={`${id}-${index}`}
              skill={skill}
              active={index === menu.index}
              onHighlight={() => menu.setActiveName(skill.id)}
              onSelect={() => menu.select(skill)}
            />
          ))}
        </div>
        {!menu.options.length && (
          <Text role="status" size="sm" p="xs" className="!text-foreground-secondary">
            {catalog.loading
              ? 'Loading workspace skills…'
              : (catalog.error ?? 'No matching skills.')}
          </Text>
        )}
        {catalog.error && (
          <Button
            variant="subtle"
            className="!text-foreground hover:!bg-foreground/10"
            onMouseDown={(event) => event.preventDefault()}
            onClick={catalog.retry}
          >
            Retry loading skills
          </Button>
        )}
      </ScrollArea.Autosize>
    </>
  )
}

export function SkillMenu({
  editor,
  context
}: {
  editor: Editor
  context: SkillContext
}): React.JSX.Element {
  const catalog = useConversationSkills(context)
  const menu = useSkillAutocomplete(editor, catalog.skills, context.disabled)
  const id = useId()
  useEffect(() => {
    const element = editor.view.dom
    if (menu.opened) {
      element.setAttribute('aria-autocomplete', 'list')
      element.setAttribute('aria-controls', id)
      if (menu.options.length) element.setAttribute('aria-activedescendant', `${id}-${menu.index}`)
    }
    return () => {
      for (const attribute of ['aria-autocomplete', 'aria-controls', 'aria-activedescendant'])
        element.removeAttribute(attribute)
    }
  }, [editor, id, menu.opened, menu.options.length, menu.index])
  return (
    <Popover
      opened={menu.opened}
      position="top-start"
      width="target"
      offset={8}
      withinPortal
      closeOnClickOutside={false}
      closeOnEscape={false}
      classNames={{
        dropdown:
          '!rounded-xl !border !border-foreground-secondary/30 !bg-background !p-2 !text-foreground'
      }}
      styles={{ dropdown: { boxShadow: '0 12px 36px var(--color-background)' } }}
    >
      <Popover.Target>
        <div className="pointer-events-none absolute inset-0" aria-hidden />
      </Popover.Target>
      <Popover.Dropdown>
        <SkillMenuContent menu={menu} catalog={catalog} id={id} />
      </Popover.Dropdown>
    </Popover>
  )
}
