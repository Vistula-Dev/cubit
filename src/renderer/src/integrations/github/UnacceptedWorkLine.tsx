import { Text } from '@mantine/core'
import { lazy, Suspense } from 'react'
import type { GitHubBranchPublicationStatus } from '../../../../shared/integrations/github/contracts'
import { TextLink } from '../../components/TextLink'
import { useSupportingPanel } from '../../components/workbench/supportingPanelContext'
import type { GitHubWorkItemScope } from './useGitHubWorkItem'

const WorkspaceDiff = lazy(() =>
  import('../../components/workspaceTools/WorkspaceDiff').then(({ WorkspaceDiff }) => ({
    default: WorkspaceDiff
  }))
)

function unacceptedWork({
  localCommit,
  changedFiles,
  latestVersion
}: GitHubBranchPublicationStatus): string | null {
  if (changedFiles)
    return (
      changedFiles +
      (changedFiles === 1 ? ' file' : ' files') +
      ' changed since the last ' +
      (latestVersion && latestVersion.commit === localCommit ? 'saved version' : 'commit')
    )
  if (latestVersion && !latestVersion.accepted)
    return 'Version ' + latestVersion.number + ' is not accepted yet'
  return null
}

export function UnacceptedWorkLine({
  publication,
  scope
}: {
  publication: GitHubBranchPublicationStatus | null
  scope: GitHubWorkItemScope
}): React.JSX.Element | null {
  const { show } = useSupportingPanel()
  const message = publication && unacceptedWork(publication)
  if (!message) return null
  return (
    <Text size="sm">
      {message}{' '}
      <TextLink
        onClick={() =>
          show({
            id: 'changes',
            title: 'Changes',
            content: (
              <Suspense fallback={<Text>Loading changes…</Text>}>
                <WorkspaceDiff
                  scope={scope}
                  hasBase
                  initialScope={
                    publication.stagedOnly
                      ? 'staged'
                      : publication.changedFiles
                        ? 'unstaged'
                        : 'branch'
                  }
                />
              </Suspense>
            )
          })
        }
      >
        View changes
      </TextLink>
    </Text>
  )
}
