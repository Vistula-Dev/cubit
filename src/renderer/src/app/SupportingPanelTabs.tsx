import { ActionIcon, Menu, Text } from '@mantine/core'
import { PlusIcon } from '@phosphor-icons/react'
import { workbenchGroups } from '../models/workbenchTabs'
import { WorkbenchTabStrip, type TabStripControls } from '../components/workbench/WorkbenchTabStrip'
import { useContext } from 'react'
import {
  SupportingPanelVisible,
  type SupportingPanelContent,
  type SupportingPanelSection
} from '../components/workbench/supportingPanelContext'

interface PanelTabsProps {
  tabs: TabStripControls
  panels: (SupportingPanelContent & { id: string })[]
  sections: SupportingPanelSection[]
  onAdd: (section: SupportingPanelSection) => void
}

function AddPanelMenu({
  sections,
  onAdd
}: Pick<PanelTabsProps, 'sections' | 'onAdd'>): React.JSX.Element {
  if (!sections.length) return <></>
  return (
    <Menu>
      <Menu.Target>
        <ActionIcon
          aria-label="Add supporting tab"
          className="sidebar-button shrink-0"
          variant="subtle"
        >
          <PlusIcon aria-hidden size={16} />
        </ActionIcon>
      </Menu.Target>
      <Menu.Dropdown className="!border-foreground-secondary/20 !bg-background-secondary !text-foreground">
        {sections.map((section) => (
          <Menu.Item
            key={section.id}
            disabled={!!section.disabledReason}
            onClick={() => onAdd(section)}
            className="!text-foreground hover:!bg-background"
          >
            {section.title}
            {section.disabledReason && (
              <Text size="xs" className="!text-foreground-secondary">
                {section.disabledReason}
              </Text>
            )}
          </Menu.Item>
        ))}
      </Menu.Dropdown>
    </Menu>
  )
}

export function SupportingPanelTabs({
  tabs,
  panels,
  sections,
  onAdd
}: PanelTabsProps): React.JSX.Element {
  const open = useContext(SupportingPanelVisible)
  const group = workbenchGroups(tabs.session.layout)[0]
  return (
    <>
      <div className="z-10 flex shrink-0 items-center gap-1 bg-background-secondary pb-2">
        {!!panels.length && (
          <WorkbenchTabStrip
            tabs={tabs}
            group={group}
            title={(tab) =>
              panels.find((panel) => panel.id === tab.id)?.title ?? 'Supporting panel'
            }
            supporting
            dragType="application/x-cubit-supporting-tab"
          />
        )}
        <AddPanelMenu sections={sections} onAdd={onAdd} />
      </div>
      <div className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto">
        {panels.map(({ id, content }) => (
          <div
            key={id}
            id={`panel-${id}`}
            role="tabpanel"
            aria-labelledby={`tab-${id}`}
            hidden={group.activeId !== id}
            className="h-full min-h-0 pt-2"
          >
            <SupportingPanelVisible value={open && group.activeId === id}>
              {content}
            </SupportingPanelVisible>
          </div>
        ))}
        {!panels.length && (
          <Text size="sm" mt="sm">
            Open a supporting tab to inspect this workbench.
          </Text>
        )}
      </div>
    </>
  )
}
