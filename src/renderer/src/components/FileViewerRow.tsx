import { Group, Text, UnstyledButton } from '@mantine/core'
import {
  CaretDownIcon,
  CaretRightIcon,
  FileIcon,
  FileCodeIcon,
  FileTextIcon,
  FileImageIcon,
  FilePdfIcon,
  FileZipIcon,
  FileAudioIcon,
  FileVideoIcon,
  FileCsvIcon,
  GearIcon,
  TerminalIcon
} from '@phosphor-icons/react'
import type { ReactNode } from 'react'

interface FileIconRule {
  pattern: RegExp
  icon: typeof FileIcon
}

const fileIconRules: FileIconRule[] = [
  { pattern: /\.(png|jpe?g|gif|webp|svg|ico|bmp|avif)$/i, icon: FileImageIcon },
  { pattern: /\.pdf$/i, icon: FilePdfIcon },
  { pattern: /\.(zip|gz|tar|7z|rar|bz2|xz)$/i, icon: FileZipIcon },
  { pattern: /\.(mp3|wav|ogg|flac|m4a|aac)$/i, icon: FileAudioIcon },
  { pattern: /\.(mp4|webm|mov|avi|mkv)$/i, icon: FileVideoIcon },
  { pattern: /\.(csv|tsv|xlsx?|ods)$/i, icon: FileCsvIcon },
  { pattern: /\.(json|ya?ml|toml|ini|config|lock)$|(^|\/)\.env(\.|$)/i, icon: GearIcon },
  { pattern: /\.(sh|bash|ps1|bat|cmd)$/i, icon: TerminalIcon },
  {
    pattern:
      /\.(tsx?|jsx?|mjs|cjs|html?|css|scss|less|py|rb|go|rs|java|c|cpp|h|cs|php|sql|vue|svelte)$/i,
    icon: FileCodeIcon
  },
  { pattern: /\.(md|mdx|txt|log|rst|rtf|docx?)$|(^|\/)(license|readme)$/i, icon: FileTextIcon }
]

export function FileTypeIcon({
  name,
  size = 16
}: {
  name: string
  size?: number
}): React.JSX.Element {
  const Icon = fileIconRules.find(({ pattern }) => pattern.test(name))?.icon ?? FileIcon
  return <Icon aria-hidden size={size} className="shrink-0" />
}
interface FileViewerRowProps {
  name: string
  onClick: () => void
  icon?: ReactNode
  expanded?: boolean
}

export function FileViewerRow({
  name,
  onClick,
  icon,
  expanded
}: FileViewerRowProps): React.JSX.Element {
  const Caret = expanded ? CaretDownIcon : CaretRightIcon
  return (
    <UnstyledButton
      type="button"
      aria-label={name}
      aria-expanded={expanded}
      onClick={onClick}
      className="!bg-transparent !text-foreground block h-8 w-full shrink-0 rounded px-2 py-1.5 text-left hover:!bg-foreground-secondary/20 focus-visible:outline-2 focus-visible:outline-foreground"
    >
      <Group gap="xs" wrap="nowrap">
        {expanded !== undefined && <Caret aria-hidden size={12} className="shrink-0" />}
        {icon ?? <FileTypeIcon name={name} />}
        <Text span size="xs" className="min-w-0 truncate" title={name}>
          {name}
        </Text>
      </Group>
    </UnstyledButton>
  )
}
