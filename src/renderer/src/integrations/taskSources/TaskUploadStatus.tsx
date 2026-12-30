import { Button, Text } from '@mantine/core'
import { useState } from 'react'
import { taskFieldLabels } from '../../../../shared/integrations/taskSources/metadata'
import { secondaryClass } from '../../components/controlClasses'
import { convertHtmlToMarkdown } from '../../utils/convertHtmlToMarkdown'
import { useTaskSource } from './taskSourceContext'
import type { TaskSourceEditor } from './useTaskSourceEditor'

export function CopyDescription({ html }: { html: string }): React.JSX.Element {
  const [error, setError] = useState(false)
  const copy = async (): Promise<void> => {
    try {
      await navigator.clipboard.writeText(await convertHtmlToMarkdown(html))
      setError(false)
    } catch {
      setError(true)
    }
  }
  return (
    <>
      <Button size="xs" className={secondaryClass} onClick={() => void copy()}>
        Copy my text
      </Button>
      {error && <Text role="alert">Could not copy the description.</Text>}
    </>
  )
}

export function TaskUploadStatus({ editor }: { editor: TaskSourceEditor }): React.JSX.Element {
  const { site } = useTaskSource()
  const edits = editor.changes.map((change) => change.label.toLowerCase())
  const unaffected =
    edits.length === 1
      ? 'Your ' + edits[0] + ' edit is not affected.'
      : 'Your edits are not affected.'
  return (
    <>
      {!editor.uploading && editor.error && <Text role="alert">Not uploaded: {editor.error}</Text>}
      {editor.remoteChanges.map(({ field, conflict }) => (
        <Text key={field} size="sm" role="status">
          {taskFieldLabels[field]}{' '}
          {conflict ? 'also changed in ' + site + '.' : 'changed in ' + site + '. ' + unaffected}
        </Text>
      ))}
      {editor.uploaded.length > 0 && (
        <Text role="status" size="sm">
          {editor.uploaded
            .map(
              ({ field, result }) =>
                taskFieldLabels[field] +
                (result === 'uploaded' ? ' uploaded.' : ' was already updated.')
            )
            .join(' ')}
        </Text>
      )}
    </>
  )
}
