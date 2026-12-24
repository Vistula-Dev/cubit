import { useEffect } from 'react'
import { useGitHubResource } from './useGitHub'

/** Below a minute, so that a merge on GitHub shows within a minute including the request. */
const intervalMilliseconds = 45_000

function ProjectSync({ projectId }: { projectId: string }): null {
  const { reply } = useGitHubResource({ action: 'syncProject', projectId }, intervalMilliseconds)
  const error = reply && !reply.ok ? reply.error : null
  useEffect(() => {
    if (error) console.warn('Could not check the pull requests of a Project:', error)
  }, [error])
  return null
}

/** Notices merges on GitHub for every open Project, whichever of its views is showing. */
export function GitHubProjectSync({ projectIds }: { projectIds: string[] }): React.JSX.Element[] {
  return projectIds.map((projectId) => <ProjectSync key={projectId} projectId={projectId} />)
}
