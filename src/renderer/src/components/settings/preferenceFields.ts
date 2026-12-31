import type { PreferenceKey } from '../../../../shared/settings'
import { isMac } from '../../utils/platform'

export interface PreferenceField {
  key: PreferenceKey
  label: string
  description: string
  step?: number
  options?: { value: string; label: string }[]
  section?: string
}
const modifiedEnter = isMac ? 'Cmd+Enter' : 'Ctrl+Enter'

export const preferenceFields: PreferenceField[] = [
  {
    key: 'agents.maxConcurrentRuns',
    label: 'Maximum concurrent Runs',
    description:
      'Maximum number of Work Item Planning, Implementation, and Review Runs active at once.'
  },
  {
    key: 'projects.defaultRepositoryLocation',
    label: 'Default repository location',
    description: 'Parent folder for new repositories. ~ refers to your home directory.'
  },
  {
    key: 'github.pullRequestTarget',
    label: 'Default pull request target',
    description:
      'Choose which branch to preselect when creating a pull request. If the source branch is unavailable, use the Project default.',
    options: [
      { value: 'project-default', label: 'Project default branch' },
      { value: 'work-item-source', label: 'Work Item source branch' }
    ]
  },
  {
    key: 'github.autoPublishBranches',
    label: 'Automatically publish new task branches',
    description:
      'Publish the starting commit when a task branch is created. Later changes and pull requests are published manually.'
  },
  {
    key: 'implementation.target',
    label: 'Implementation model',
    description: 'Default model target and reasoning effort for implementation conversations.'
  },
  {
    key: 'planning.estimateTarget',
    label: 'Difficulty estimate model',
    description: 'Default model target and reasoning effort for difficulty estimates.'
  },
  {
    key: 'planning.planningTarget',
    label: 'Planning model',
    description: 'Default model target and reasoning effort for planning conversations.'
  },
  {
    key: 'review.target',
    label: 'Review model',
    description: 'Default model target and reasoning effort for review conversations.'
  },
  {
    key: 'git.commitMessageTarget',
    label: 'Commit message model',
    description:
      'Model target and reasoning effort for generated commit messages. When unset, the model of the run being committed is used.'
  },
  {
    key: 'git.pullRequestSummaryTarget',
    label: 'Pull request summary model',
    description:
      'Model target and reasoning effort for generated pull request descriptions. When unset, the review or implementation model is used.'
  },
  {
    key: 'git.removeAgentCredits',
    section: 'github',
    label: 'Remove agent credits',
    description:
      'Remove agent co-author trailers and “generated with” footers from commit messages, pull request descriptions, and squash or merge commit messages. GitHub auto-merge and rebase merges keep GitHub’s own message.'
  },
  {
    key: 'ideas.discussionTarget',
    label: 'Idea discussion model',
    description:
      'Default model target and reasoning effort for new Idea brainstorming chats. When unset, the default conversation model is used.'
  },
  {
    key: 'ideas.discoveryTarget',
    label: 'Idea discovery model',
    description:
      'Default model target and reasoning effort for extracting Idea discussion suggestions and Project defaults.'
  },
  {
    key: 'ideas.specificationTarget',
    label: 'Idea specification model',
    description: 'Default model target and reasoning effort for drafting Idea specifications.'
  },
  {
    key: 'ideas.breakdownTarget',
    label: 'Idea breakdown model',
    description: 'Default model target and reasoning effort for generating Idea ticket breakdowns.'
  },
  {
    key: 'search.fuzzy',
    label: 'Fuzzy search by default',
    description:
      'Match typed characters in order even when letters are skipped. Toggling fuzzy search in Search updates this setting.'
  },
  {
    key: 'workItem.richTextControls',
    label: 'Work item rich text controls',
    description:
      'Show formatting buttons in work item descriptions. Formatting and Markdown remain supported.'
  },
  {
    key: 'appearance.theme',
    label: 'Theme',
    description: 'Choose a color scheme for all Cubit windows.',
    options: [
      { value: 'dark', label: 'Dark' },
      { value: 'light', label: 'Light' },
      { value: 'system', label: 'Match system' }
    ]
  },
  {
    key: 'appearance.fontFamily',
    label: 'Interface font',
    description:
      'Used wherever no other font applies. Select a font or enter a font family and fallbacks.',
    section: 'fonts'
  },
  {
    key: 'appearance.chatFontFamily',
    label: 'Chat font',
    description:
      'Used in chat messages and composer content. Select a font or enter a font family and fallbacks.',
    section: 'fonts'
  },
  {
    key: 'appearance.codeFontFamily',
    label: 'Code font',
    description:
      'Used in Markdown inline code and code blocks. Select a font or enter a font family and fallbacks.',
    section: 'fonts'
  },
  {
    key: 'appearance.fontSize',
    label: 'UI font size',
    description: 'Base text size in pixels.'
  },
  {
    key: 'appearance.zoom',
    label: 'UI zoom',
    description: 'Scale the entire interface. 1 means 100%.',
    step: 0.05
  },
  {
    key: 'sidebar.groupByProject',
    label: 'Group conversations by project',
    description: 'Use project groups instead of a flat list.'
  },
  {
    key: 'sidebar.split',
    label: 'Sidebar conversation space',
    description: 'Percentage of sidebar space reserved for conversations.'
  },
  {
    key: 'terminal.fontFamily',
    label: 'Terminal font family',
    description:
      'Select a font or enter a font family and fallbacks. A monospace font is recommended.',
    section: 'fonts'
  },
  {
    key: 'terminal.fontSize',
    label: 'Terminal font size',
    description: 'Terminal text size in pixels.'
  },
  {
    key: 'terminal.askBeforeMultilinePaste',
    label: 'Ask before pasting several lines',
    description: 'Show a preview when the shell would run pasted lines immediately.'
  },
  {
    key: 'terminal.cursorBlink',
    label: 'Terminal cursor blinking',
    description: 'Blink the cursor in open terminals.'
  },
  {
    key: 'terminal.scrollback',
    label: 'Terminal scrollback',
    description: 'Maximum retained lines above the visible terminal.'
  },
  {
    key: 'conversation.defaultProvider',
    label: 'Default conversation provider',
    description:
      'New conversations use this provider’s default model and reasoning effort. Existing selections are retained.'
  },
  {
    key: 'conversation.whileActive',
    label: 'While the agent works',
    description:
      'Steer adds a new message to the running Turn. Queue sends it after the Turn ends.',
    options: [
      { value: 'steer', label: 'Steer' },
      { value: 'queue', label: 'Queue' }
    ]
  },
  {
    key: 'conversation.sendWith',
    label: 'Send messages with',
    description: `When ${modifiedEnter} sends, Enter adds a line. Shift+Enter always does.`,
    options: [
      { value: 'enter', label: 'Enter' },
      { value: 'multiline-ctrl-enter', label: `${modifiedEnter} for multiline messages` },
      { value: 'ctrl-enter', label: `${modifiedEnter} always` }
    ]
  }
]
