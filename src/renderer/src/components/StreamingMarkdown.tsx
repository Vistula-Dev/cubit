import { useState } from 'react'
import type { ConversationCitation } from '../../../shared/conversations'
import { createStreamingMarkdownSplitter } from '../utils/splitStreamingMarkdown'
import { AssistantMarkdown } from './AssistantMarkdown'

const maxLiveMarkdownLength = 4096

function StreamingMarkdownPart({
  content,
  citations,
  fade = false
}: {
  content: string
  citations?: ConversationCitation[]
  fade?: boolean
}): React.JSX.Element {
  return content.length > maxLiveMarkdownLength ? (
    <div className="chat-content whitespace-pre-wrap break-words">{content}</div>
  ) : (
    <AssistantMarkdown
      className="chat-content"
      content={content}
      citations={citations}
      fade={fade}
    />
  )
}

export function StreamingMarkdown({
  content,
  citations
}: {
  content: string
  citations?: ConversationCitation[]
}): React.JSX.Element {
  const [split] = useState(createStreamingMarkdownSplitter)
  const { completed, current } = split(content)
  return (
    <div className="space-y-2">
      {completed.map((part, index) => (
        <StreamingMarkdownPart key={index} content={part} citations={citations} />
      ))}
      {current && (
        <StreamingMarkdownPart
          key={completed.length}
          content={current}
          citations={citations}
          fade
        />
      )}
    </div>
  )
}
