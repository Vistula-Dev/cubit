import type { Conversation } from '../../../shared/conversations'
import type { Idea, IdeaSource } from '../../../shared/ideas'
import type { Project } from '../models/Project'
import type { IdeaState } from '../utils/useIdeas'

export interface IdeaWorkspaceContext {
  idea: Idea
  state: IdeaState
  projects: Project[]
  conversations: Conversation[]
}

export type IdeaDialogKind = 'edit' | 'project' | 'research' | 'question' | 'finding'

export interface IdeaSidebarContext extends IdeaWorkspaceContext {
  onSource: (source: IdeaSource) => void
  onDialog: (dialog: IdeaDialogKind) => void
  onSpecification: () => void
  onDecisions: () => void
}
