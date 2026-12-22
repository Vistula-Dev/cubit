import { Button, Modal, Stack, Text } from '@mantine/core'
import { useState } from 'react'
import { useGitHubSignInTerminal } from './useGitHubSignInTerminal'
import { buttonClass } from '../../components/controlClasses'

function SignInInstructions(): React.JSX.Element {
  return (
    <>
      <Text>
        Follow the prompts below. Use the arrow keys and Enter to choose an option. GitHub will open
        your browser so you can approve access.
      </Text>
      <Text size="sm">
        If the browser does not open, use the address and one-time code shown below. Keep this
        dialog open until sign-in finishes.
      </Text>
    </>
  )
}

function SignInTerminal({ onFinished }: { onFinished: () => void }): React.JSX.Element {
  const { host, error } = useGitHubSignInTerminal(onFinished)
  return (
    <>
      <div
        ref={host}
        aria-label="GitHub sign-in terminal"
        className="overflow-hidden bg-background"
      />
      {error && <Text role="alert">{error}</Text>}
    </>
  )
}

function SignInDialog({
  onClose,
  onCheck
}: {
  onClose: () => void
  onCheck: () => void
}): React.JSX.Element {
  return (
    <Modal
      opened
      title="Sign in to GitHub"
      closeButtonProps={{ 'aria-label': 'Close GitHub sign-in' }}
      onClose={onClose}
      size="xl"
      classNames={{
        content: '!bg-background !text-foreground',
        header: '!bg-background !text-foreground',
        close: '!text-foreground'
      }}
    >
      <Stack gap="sm">
        <SignInInstructions />
        <SignInTerminal onFinished={onCheck} />
        <Button className={buttonClass} onClick={onCheck}>
          Check connection
        </Button>
        <Text size="xs">
          Closing this dialog stops an unfinished sign-in. Completed sign-in is shared with GitHub
          CLI on this computer.
        </Text>
      </Stack>
    </Modal>
  )
}

export function GitHubSignIn({ onCheck }: { onCheck: () => void }): React.JSX.Element {
  const [opened, setOpened] = useState(false)
  return (
    <>
      <Button className={buttonClass} onClick={() => setOpened(true)}>
        Sign in to GitHub
      </Button>
      {opened && (
        <SignInDialog
          onClose={() => {
            setOpened(false)
            onCheck()
          }}
          onCheck={onCheck}
        />
      )}
    </>
  )
}
