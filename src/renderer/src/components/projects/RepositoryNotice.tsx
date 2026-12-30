import { Button, Group, Text } from '@mantine/core'
import { useState } from 'react'
import { buttonClass } from '../controlClasses'
import { FirstCommitDialog } from './FirstCommitDialog'
import { useRepositoryState } from './useRepositoryState'

/** Says on the board why agents cannot start from the Project's repository yet. */
export function RepositoryNotice({ projectId }: { projectId: string }): React.JSX.Element {
  const { repository, refresh } = useRepositoryState(projectId)
  const [committing, setCommitting] = useState(false)
  return (
    <>
      {repository && repository.status !== 'ready' && (
        <Group
          gap="sm"
          mb="sm"
          className="rounded border border-foreground-secondary/30 bg-background-secondary p-3"
        >
          <Text size="sm" role="status">
            {repository.status === 'noCommit'
              ? 'This repository has no commits yet. Agents need one to start from.'
              : repository.reason}
          </Text>
          {repository.status === 'noCommit' && (
            <Button
              className={buttonClass}
              size="compact-sm"
              onClick={() => {
                void refresh()
                setCommitting(true)
              }}
            >
              Make first commit…
            </Button>
          )}
        </Group>
      )}
      {committing && repository && (
        <FirstCommitDialog
          projectId={projectId}
          repository={repository}
          onRefresh={refresh}
          onClose={() => setCommitting(false)}
        />
      )}
    </>
  )
}
