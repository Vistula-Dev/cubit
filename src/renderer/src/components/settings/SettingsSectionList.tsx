import { Tabs, Text } from '@mantine/core'
import { Fragment } from 'react'
import { settingsGroups } from './settingsSections'

export function SettingsSectionList(): React.JSX.Element {
  return (
    <Tabs.List>
      {settingsGroups.map((group) => (
        <Fragment key={group.label}>
          <Text
            component="h2"
            size="xs"
            fw={600}
            className="px-3 pt-3 pb-1 text-foreground-secondary"
          >
            {group.label}
          </Text>
          {group.sections.map(({ value, label }) => (
            <Tabs.Tab key={value} value={value}>
              {label}
            </Tabs.Tab>
          ))}
        </Fragment>
      ))}
    </Tabs.List>
  )
}
