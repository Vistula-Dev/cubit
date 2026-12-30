import { Button, Stack, Text } from '@mantine/core'
import { CaretDownIcon, CaretRightIcon } from '@phosphor-icons/react'
import { useEffect, useState } from 'react'
import { convertHtmlToMarkdown } from '../../utils/convertHtmlToMarkdown'
import { secondaryClass } from '../controlClasses'
import { ChangedText, ComparisonLegend, type ComparisonSide } from '../ideas/ChangedText'
import type { DraftChange, DraftDescription, DraftText } from './tabContext'

/** Both versions as readable text, or null while rich text is being converted. */
function useReadableVersions({ saved, edited, html }: DraftText): DraftText | null {
  const [converted, setConverted] = useState<DraftText | null>(null)
  useEffect(() => {
    if (!html) return
    let current = true
    void Promise.all([convertHtmlToMarkdown(saved), convertHtmlToMarkdown(edited)])
      .then(([saved, edited]) => ({ saved, edited }))
      .catch(() => ({ saved, edited }))
      .then((versions) => {
        if (current) setConverted(versions)
      })
    return () => {
      current = false
    }
  }, [saved, edited, html])
  return html ? converted : { saved, edited }
}

function TextVersion({
  label,
  text,
  side
}: {
  label: string
  text: DraftText
  side: ComparisonSide
}): React.JSX.Element {
  return (
    <div className="min-w-0">
      <Text size="sm" className="!text-foreground-secondary">
        {label}
      </Text>
      <ChangedText before={text.saved} after={text.edited} side={side} />
    </div>
  )
}

/** Two versions of one field side by side, with their differences marked. */
export function TextComparison({
  label,
  labels = ['Saved', 'Edited'],
  text
}: {
  label: string
  labels?: [saved: string, edited: string]
  text: DraftText
}): React.JSX.Element {
  const versions = useReadableVersions(text)
  return (
    <section aria-label={label} className="min-w-0">
      <Text fw={600}>{label}</Text>
      {versions && (
        <div className="grid min-w-0 grid-cols-1 gap-4 @md:grid-cols-2">
          <TextVersion label={labels[0]} text={versions} side="before" />
          <TextVersion label={labels[1]} text={versions} side="after" />
        </div>
      )}
    </section>
  )
}

function TextComparisons({ changes }: { changes: DraftChange[] }): React.JSX.Element | null {
  const [expanded, setExpanded] = useState(false)
  if (!changes.some(({ text }) => text)) return null
  const Caret = expanded ? CaretDownIcon : CaretRightIcon
  return (
    <>
      <Button
        className={`self-start ${secondaryClass}`}
        size="xs"
        leftSection={<Caret aria-hidden />}
        aria-expanded={expanded}
        onClick={() => setExpanded(!expanded)}
      >
        View changes
      </Button>
      {expanded && (
        <Stack gap="sm" className="@container min-w-0">
          <ComparisonLegend />
          {changes.map(
            ({ label, text }, index) =>
              text && <TextComparison key={index} label={label} text={text} />
          )}
        </Stack>
      )}
    </>
  )
}

function describeDiscard({ changes, discardNote }: DraftDescription): string {
  if (discardNote) return discardNote
  const fields = new Intl.ListFormat('en').format(changes.map(({ label }) => label.toLowerCase()))
  return `Discarding restores the last saved ${fields}.`
}

/** Names the edited record, lists its changed fields and says what discarding brings back. */
export function DraftChanges({ draft }: { draft: DraftDescription }): React.JSX.Element {
  return (
    <Stack gap="xs" className="min-w-0">
      <div>
        <Text fw={600} className="[overflow-wrap:anywhere]">
          {draft.name}
        </Text>
        <Text size="sm" className="!text-foreground-secondary [overflow-wrap:anywhere]">
          {[draft.type, draft.project].filter(Boolean).join(' · ')}
        </Text>
      </div>
      {draft.changes.length > 0 && (
        <div>
          <Text size="sm">Changed:</Text>
          <ul className="m-0 list-disc pl-5 text-sm [overflow-wrap:anywhere]">
            {draft.changes.map(({ label }, index) => (
              <li key={index}>{label}</li>
            ))}
          </ul>
        </div>
      )}
      <TextComparisons changes={draft.changes} />
      <Text size="sm">{describeDiscard(draft)}</Text>
    </Stack>
  )
}
