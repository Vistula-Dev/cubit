import { ActionIcon } from '@mantine/core'
import { PaperclipIcon } from '@phosphor-icons/react'
import { useRef } from 'react'
import type { AttachmentPolicy } from '../../../../../shared/attachmentPolicy'

export function AttachButton({
  policy,
  disabled,
  onFiles
}: {
  policy: AttachmentPolicy
  disabled: boolean
  onFiles: (files: FileList) => void
}): React.JSX.Element {
  const fileInput = useRef<HTMLInputElement>(null)
  return (
    <>
      <input
        aria-label="Attach files"
        hidden
        disabled={disabled}
        accept={policy.fileReferences === false ? policy.imageMimeTypes.join(',') : undefined}
        multiple
        onChange={(event) => {
          if (event.currentTarget.files) onFiles(event.currentTarget.files)
          event.currentTarget.value = ''
        }}
        ref={fileInput}
        type="file"
      />
      <ActionIcon
        aria-label="Attach files"
        className="!bg-transparent !text-foreground hover:!bg-background"
        disabled={disabled}
        onClick={() => fileInput.current?.click()}
        variant="transparent"
      >
        <PaperclipIcon />
      </ActionIcon>
    </>
  )
}
