import { Text } from '@mantine/core'
import {
  ideaDiscussionLimitLabel,
  ideaDiscussionMaxBytes,
  ideaDiscussionWarningBytes
} from '../../../../shared/ideas/ideaDiscussionSize'

/** Warns when a discussion approaches or exceeds the specification drafting limit. */
export function IdeaDiscussionLimitNotice({ bytes }: { bytes: number }): React.JSX.Element | null {
  if (bytes < ideaDiscussionWarningBytes) return null
  return (
    <Text size="sm" role="status" className="!text-foreground-secondary">
      {bytes > ideaDiscussionMaxBytes
        ? `This discussion exceeds the ${ideaDiscussionLimitLabel} limit for AI drafts of a specification.`
        : `This discussion is approaching the ${ideaDiscussionLimitLabel} limit for AI drafts of a specification (${Math.floor(bytes / 1000)} KB).`}
    </Text>
  )
}
