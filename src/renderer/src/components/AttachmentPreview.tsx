import { Text } from '@mantine/core'
import { useState } from 'react'
import type { ConversationAttachment } from '../../../shared/conversations'
import { parseDelimitedTable } from '../utils/parseDelimitedTable'

interface AttachmentPreviewProps {
  attachment: ConversationAttachment | null
  error?: string
  loading?: boolean
}

const textExtensions = new Set([
  'css',
  'html',
  'js',
  'json',
  'jsx',
  'log',
  'md',
  'py',
  'sql',
  'text',
  'toml',
  'ts',
  'tsx',
  'txt',
  'xml',
  'yaml',
  'yml'
])
const mediaMimeTypes: Record<string, string> = {
  svg: 'image/svg+xml',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  webm: 'video/webm',
  ogv: 'video/ogg',
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  ogg: 'audio/ogg'
}

function decodeText(data: string): string | null {
  try {
    const bytes = Uint8Array.from(atob(data), (char) => char.charCodeAt(0))
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    return null
  }
}

function TablePreview({ text, delimiter }: { text: string; delimiter: string }): React.JSX.Element {
  const rows = parseDelimitedTable(text.slice(0, 200_000), delimiter)
  return (
    <div className="max-h-[75vh] overflow-auto">
      <table className="border-collapse text-left text-sm">
        <tbody>
          {rows.map((row, rowIndex) => (
            <tr key={rowIndex}>
              {row.slice(0, 30).map((cell, cellIndex) => (
                <td
                  key={cellIndex}
                  className="border border-foreground-secondary px-2 py-1 align-top"
                >
                  {cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {(rows.length === 100 || text.length > 200_000) && (
        <Text size="xs">Preview limited to 100 rows or 200,000 characters.</Text>
      )}
    </div>
  )
}

function MediaPreview({
  attachment,
  extension,
  kind
}: {
  attachment: ConversationAttachment
  extension: string
  kind: 'image' | 'video' | 'audio'
}): React.JSX.Element {
  const [failed, setFailed] = useState(false)
  if (failed) return <Text size="sm">This file could not be previewed.</Text>
  const mimeType = attachment.mimeType.toLowerCase()
  const fallbackMimeType =
    mediaMimeTypes[extension] ??
    (kind === 'image' ? 'image/png' : kind === 'video' ? 'video/mp4' : 'audio/mp4')
  const dataUrl = `data:${mimeType && mimeType !== 'application/octet-stream' ? mimeType : fallbackMimeType};base64,${attachment.data}`
  if (kind === 'image')
    return (
      <img
        alt={attachment.name}
        className="max-h-[75vh] max-w-full object-contain"
        onError={() => setFailed(true)}
        src={dataUrl}
      />
    )
  if (kind === 'video')
    return (
      <video
        className="max-h-[75vh] max-w-full"
        controls
        onError={() => setFailed(true)}
        src={dataUrl}
      />
    )
  return <audio className="w-full" controls onError={() => setFailed(true)} src={dataUrl} />
}

export function AttachmentPreview({
  attachment,
  error,
  loading = false
}: AttachmentPreviewProps): React.JSX.Element {
  const extension = attachment?.name.split('.').at(-1)?.toLowerCase() ?? ''
  const mimeType = attachment?.mimeType.toLowerCase() ?? ''
  const table = mimeType === 'text/csv' || ['csv', 'tsv'].includes(extension)
  const textFile = table || mimeType.startsWith('text/') || textExtensions.has(extension)
  const text = attachment && textFile ? decodeText(attachment.data) : null

  if (loading) return <Text size="sm">Opening attachment…</Text>
  if (error) return <Text size="sm">{error}</Text>
  if (!attachment) return <Text size="sm">Attachment is unavailable.</Text>
  if (textFile) {
    if (text === null) return <Text size="sm">This file could not be read as text.</Text>
    if (table) return <TablePreview delimiter={extension === 'tsv' ? '\t' : ','} text={text} />
    return (
      <pre className="max-h-[75vh] overflow-auto whitespace-pre-wrap break-words text-sm text-foreground">
        {text.slice(0, 200_000)}
        {text.length > 200_000 && '\n\nPreview limited to 200,000 characters.'}
      </pre>
    )
  }
  const kind =
    mimeType.startsWith('image/') ||
    ['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'bmp'].includes(extension)
      ? 'image'
      : mimeType.startsWith('video/') || ['mp4', 'webm', 'mov', 'ogv'].includes(extension)
        ? 'video'
        : mimeType.startsWith('audio/') || ['mp3', 'wav', 'ogg', 'm4a'].includes(extension)
          ? 'audio'
          : null
  return kind ? (
    <MediaPreview attachment={attachment} extension={extension} kind={kind} />
  ) : (
    <Text size="sm">Preview is unavailable for this file type.</Text>
  )
}
