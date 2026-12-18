import type { ConversationCitation } from '../../../shared/conversations'
import { splitStreamingMarkdown } from '../utils/splitStreamingMarkdown'
import { AssistantMarkdown } from './AssistantMarkdown'

const maxLiveMarkdownLength = 4096

function StreamingMarkdownPart({
  content,
  citations
}: {
  content: string
  citations?: ConversationCitation[]
}): React.JSX.Element {
  return content.length > maxLiveMarkdownLength ? (
    <div className="chat-content whitespace-pre-wrap break-words">{content}</div>
  ) : (
    <AssistantMarkdown className="chat-content" content={content} citations={citations} />
  )
}

export function StreamingMarkdown({
  content,
  citations
}: {
  content: string
  citations?: ConversationCitation[]
}): React.JSX.Element {
  const { completed, current } = splitStreamingMarkdown(content)
  return (
    <div className="space-y-2">
      {completed.map((part, index) => (
        <StreamingMarkdownPart key={index} content={part} citations={citations} />
      ))}
      {current && <StreamingMarkdownPart content={current} citations={citations} />}
    </div>
  )
}
