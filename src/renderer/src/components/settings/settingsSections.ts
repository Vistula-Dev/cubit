import { preferenceFields, type PreferenceField } from './preferenceFields'
export type PreferenceCategory = (typeof preferenceCategories)[number]['value']
export type SettingsTab = Section['value']
export const settingsGroups = [
  {
    label: 'Preferences',
    sections: [
      {
        value: 'general',
        label: 'General',
        sections: { projects: 'Projects', workItem: 'Work Items', search: 'Search' }
      },
      {
        value: 'appearance',
        label: 'Appearance',
        sections: { appearance: 'Interface', fonts: 'Fonts', sidebar: 'Sidebar' }
      },
      { value: 'terminal', label: 'Terminal', sections: { terminal: 'Terminal' } }
    ]
  },
  {
    label: 'Agents',
    sections: [
      {
        value: 'agents',
        label: 'Agents',
        sections: {
          agents: 'Runs',
          conversation: 'Conversations',
          planning: 'Planning',
          implementation: 'Implementation',
          review: 'Review',
          git: 'Git',
          ideas: 'Ideas'
        }
      },
      { value: 'providers', label: 'Providers' }
    ]
  },
  {
    label: 'Connections',
    sections: [
      { value: 'integrations', label: 'Integrations' },
      { value: 'github', label: 'Git & GitHub', sections: { github: 'Git & GitHub' } }
    ]
  },
  {
    label: 'Cubit',
    sections: [
      { value: 'updates', label: 'Updates' },
      { value: 'diagnostics', label: 'Diagnostics' },
      { value: 'advanced', label: 'Advanced' }
    ]
  }
] as const

type Section = (typeof settingsGroups)[number]['sections'][number]
export const preferenceCategories = settingsGroups
  .flatMap<Section>((group) => group.sections)
  .filter((entry) => 'sections' in entry)

/** The section with the field, which is the prefix of its key unless the field names another. */
export function sectionOf({ key, section }: PreferenceField): string {
  return section ?? key.split('.')[0]
}

export function categoryOf(key: PreferenceField['key']): PreferenceCategory | undefined {
  const field = preferenceFields.find((field) => field.key === key)
  return field && preferenceCategories.find(({ sections }) => sectionOf(field) in sections)?.value
}
