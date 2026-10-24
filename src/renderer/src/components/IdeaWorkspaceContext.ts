import type { Conversation } from '../../../shared/conversations'
import type { Idea, IdeaSource } from '../../../shared/ideas'
import type { Project } from '../models/Project'
import type { IdeaState } from '../utils/useIdeas'
import type { IdeaDiscussionState } from '../utils/useIdeaDiscussion'

export interface IdeaWorkspaceContext {
  idea: Idea
  state: IdeaState
  projects: Project[]
  conversations: Conversation[]
}

export type IdeaDialogKind = 'edit' | 'project' | 'question' | 'finding'

export interface IdeaSidebarContext extends IdeaWorkspaceContext {
  discovery: IdeaDiscussionState
  onResearchQuestion: (question: Idea['questions'][number]) => void
  onSource: (source: IdeaSource) => void
  onDialog: (dialog: IdeaDialogKind) => void
  onSpecification: () => void
  onDecisions: () => void
}
