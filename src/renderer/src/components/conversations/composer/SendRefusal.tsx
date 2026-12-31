import { Anchor, Button, Group, Stack, Text } from '@mantine/core'
import type { SendRefusal as Refusal } from '../../../../../shared/conversations'
import { ConfirmationModal, DialogFrame } from '../../ConfirmationModal'
import { buttonClass, secondaryClass } from '../../controlClasses'
import { useSupportingPanel } from '../../workbench/supportingPanelContext'
import { useOpenConversation } from '../conversationNavigationContext'
import { useConversationAction } from '../useConversationAction'

type RefusalOf<Kind extends Refusal['kind']> = Extract<Refusal, { kind: Kind }>

/** What the user can answer when a message needs a branch. */
export interface BranchAnswers {
  /** Sends the message on the branch that is checked out now. */
  onContinue: () => void
  onSwitch: () => void
  onCancel: () => void
}

/** A sentence below the composer with the place that helps. */
function RefusalNotice({
  text,
  linkLabel,
  onOpen,
  children
}: {
  text: string
  linkLabel: string
  onOpen: () => void
  children?: React.ReactNode
}): React.JSX.Element {
  return (
    <Stack role="alert" gap={4} mt="xs" px="sm">
      <Text size="sm" className="break-words">
        {text}{' '}
        <Anchor
          className="!text-foreground"
          component="button"
          inherit
          onClick={onOpen}
          type="button"
          underline="always"
        >
          {linkLabel}
        </Anchor>
      </Text>
      {children}
    </Stack>
  )
}

function CheckoutBusy({
  conversation: { id, title }
}: RefusalOf<'checkoutBusy'>): React.JSX.Element {
  const openConversation = useOpenConversation()
  const { error, run } = useConversationAction()
  const open = async (): Promise<void> => {
    const reply = await run({ action: 'read', conversationId: id })
    if (reply?.conversation) openConversation(reply.conversation)
  }
  return (
    <RefusalNotice
      text={`${title} is working here.`}
      linkLabel="Open Conversation"
      onOpen={() => void open()}
    >
      {error && <Text size="sm">{error}</Text>}
    </RefusalNotice>
  )
}

function LocalChanges({ branch, files }: RefusalOf<'localChanges'>): React.JSX.Element {
  const { show } = useSupportingPanel()
  return (
    <RefusalNotice
      text={`Switching to ${branch} would overwrite your local changes. Commit or move them first.`}
      linkLabel="Open Changes"
      onOpen={() => show({ id: 'changes', title: 'Changes', content: null })}
    >
      {files.length > 0 && (
        <ul
          aria-label="Files with local changes"
          className="max-h-24 list-disc overflow-y-auto pl-5 text-sm text-foreground-secondary"
        >
          {files.map((file) => (
            <li key={file} className="break-all">
              {file}
            </li>
          ))}
        </ul>
      )}
    </RefusalNotice>
  )
}

function MovedCheckout({
  currentBranch,
  branch,
  onContinue,
  onSwitch,
  onCancel
}: RefusalOf<'confirmBranch'> & BranchAnswers): React.JSX.Element {
  return (
    <DialogFrame title="Checkout changed" size="lg" onClose={onCancel}>
      <Stack gap="md">
        <Text className="break-words">
          {currentBranch
            ? `The checkout is now on ${currentBranch}.`
            : 'The checkout is no longer on a branch.'}
        </Text>
        <Group gap="xs">
          <Button className={buttonClass} maw="100%" onClick={onContinue}>
            {currentBranch ? `Continue on ${currentBranch}` : 'Continue without a branch'}
          </Button>
          {branch && (
            <Button className={secondaryClass} maw="100%" onClick={onSwitch}>
              {`Switch to ${branch} and send`}
            </Button>
          )}
          <Button className="!text-foreground-secondary" onClick={onCancel} variant="outline">
            Cancel
          </Button>
        </Group>
      </Stack>
    </DialogFrame>
  )
}

/** Says why a message was not sent and offers what the user can do about it. */
export function SendRefusal({
  refusal,
  ...answers
}: BranchAnswers & { refusal: Refusal }): React.JSX.Element {
  switch (refusal.kind) {
    case 'checkoutBusy':
      return <CheckoutBusy {...refusal} />
    case 'localChanges':
      return <LocalChanges {...refusal} />
    case 'confirmBranch':
      return refusal.moved ? (
        <MovedCheckout {...refusal} {...answers} />
      ) : (
        <ConfirmationModal
          title="Switch branch"
          text={`Switch to unowned branch ${refusal.branch}? This may carry working tree changes into that branch.`}
          confirmLabel="Switch and send"
          onConfirm={answers.onSwitch}
          onCancel={answers.onCancel}
        />
      )
  }
}
