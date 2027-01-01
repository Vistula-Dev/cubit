import type { Conversation } from '../../../../shared/conversations'
import type { Idea, IdeaSource } from '../../../../shared/ideas/ideas'
import type { Project } from '../../../../shared/projects'
import type { IdeaState } from './useIdeas'
import type { IdeaDiscussionState } from './useIdeaDiscussion'
import type { RecordKind } from './discussions/ideaMessageContext'
import type { CreateProject } from '../projects/NewProjectModal'

/** The tab values that hold which discussion, view, and suggestion review state of an Idea are open. */
export const ideaTabKeys = {
  conversation: 'idea-conversation',
  view: 'idea-view',
  focusComposer: 'idea-focus-composer',
  selectedSuggestion: 'idea-selected-suggestion',
  suggestionEditPrefix: 'idea-suggestion-edit:'
}

export interface IdeaWorkspaceProps {
  idea: Idea
  state: IdeaState
  projects: Project[]
  conversations: Conversation[]
}

export type IdeaDialogKind = 'edit' | 'project' | RecordKind

export interface IdeaSidebarProps extends IdeaWorkspaceProps {
  conversationId: string
  onCreateProject: CreateProject
  discovery: IdeaDiscussionState
  onResearchQuestion: (question: Idea['questions'][number]) => void
  onSource: (source: IdeaSource) => void
  onDialog: (dialog: IdeaDialogKind) => void
  onSpecification: () => void
}

export type IdeaSourceProps = Pick<IdeaSidebarProps, 'conversations' | 'onSource'>
export type IdeaSuggestionProps = IdeaSourceProps & Pick<IdeaSidebarProps, 'idea' | 'state'>
