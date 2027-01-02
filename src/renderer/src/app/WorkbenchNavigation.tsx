import { useMemo, useState } from 'react'
import type { ConversationSummary } from '../../../shared/conversations'
import { ConfirmationModal } from '../components/ConfirmationModal'
import { RenameConversationModal } from '../components/conversations/RenameConversationModal'
import { useCaptureIdea } from '../components/ideas/capture/useCaptureIdea'
import { Sidebar } from '../components/sidebar/Sidebar'
import { activeContext, type Workbench } from './useWorkbench'

interface WorkbenchNavigationProps {
  workbench: Workbench
  newProjectOpen: boolean
  onNewProject: () => void
}

/** Connects the sidebar to the open tabs. */
export function WorkbenchNavigation({
  workbench,
  newProjectOpen,
  onNewProject
}: WorkbenchNavigationProps): React.JSX.Element {
  const [renamingId, setRenamingId] = useState<string | null>(null)
  const [deleting, setDeleting] = useState<ConversationSummary | null>(null)
  const captureIdea = useCaptureIdea()
  const { projects, ideas, tabs } = workbench
  const { conversations, rename, remove, archive, restore } = workbench.conversations
  const ideaConversations = useMemo(
    () => conversations.filter(({ projectId }) => projectId === null),
    [conversations]
  )
  const projectConversations = useMemo(
    () => conversations.filter(({ projectId }) => projectId !== null),
    [conversations]
  )
  const renaming = conversations.find(({ id }) => id === renamingId)
  const active = activeContext(workbench)
  const content = active.tab?.content
  const selected = (kind: 'idea' | 'conversation' | 'workItem'): string | null =>
    content?.kind === kind ? content.entityId : null
  return (
    <>
      <Sidebar
        ideas={ideas.ideas}
        ideaConversations={ideaConversations}
        conversations={projectConversations}
        projects={projects.projects}
        workItems={projects.workItems}
        currentIdeaId={selected('idea')}
        currentConversationId={selected('conversation')}
        currentWorkItemId={selected('workItem')}
        currentProjectId={active.project?.id ?? null}
        ideasSelected={content?.kind === 'ideas'}
        inboxSelected={content?.kind === 'inbox'}
        newProjectSelected={newProjectOpen}
        onNewProject={onNewProject}
        onNewIdea={() => captureIdea()}
        onOpenIdeas={() => tabs.open({ kind: 'ideas', entityId: 'all' }, true)}
        onOpenIdea={({ id }, permanent) => tabs.open({ kind: 'idea', entityId: id }, permanent)}
        onOpenConversation={({ id, projectId }, permanent) =>
          tabs.open({ kind: 'conversation', entityId: id, projectId }, permanent)
        }
        onOpenInbox={(permanent) => tabs.open({ kind: 'inbox' }, permanent)}
        onOpenBriefing={() => tabs.open({ kind: 'dailyBriefing' }, true)}
        onOpenTab={(content, permanent) => tabs.open(content, permanent)}
        onOpenProject={({ id }, permanent) =>
          tabs.open({ kind: 'project', entityId: id }, permanent)
        }
        onOpenWorkItem={({ id }, permanent) =>
          tabs.open({ kind: 'workItem', entityId: id }, permanent)
        }
        onArchiveConversation={(conversation) => void archive(conversation)}
        onRestoreConversation={(conversation) => void restore(conversation)}
        onDeleteConversation={setDeleting}
        onRenameConversation={({ id }) => setRenamingId(id)}
      />
      {renaming && (
        <RenameConversationModal
          key={renaming.id}
          conversation={renaming}
          onClose={() => setRenamingId(null)}
          onRename={rename}
        />
      )}
      {deleting && (
        <ConfirmationModal
          title="Delete Conversation"
          text={`Delete ${deleting.title}?`}
          confirmLabel="Delete"
          destructive
          onConfirm={() => {
            setDeleting(null)
            void remove(deleting)
          }}
          onCancel={() => setDeleting(null)}
        />
      )}
    </>
  )
}
