import { Button, Group, Stack, Text } from '@mantine/core'
import type { ReactNode } from 'react'
import {
  describeSendRefusal,
  type SendRefusal as Refusal
} from '../../../../../shared/conversations'
import { ConfirmationModal, DialogFrame } from '../../ConfirmationModal'
import { buttonClass, secondaryClass } from '../../controlClasses'
import { TextLink } from '../../TextLink'
import { OpenChangesLink } from '../OpenChangesLink'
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

/** A sentence below the composer with a link to the place that helps. */
function RefusalNotice({
  text,
  link,
  children
}: {
  text: string
  link: ReactNode
  children?: ReactNode
}): React.JSX.Element {
  return (
    <Stack role="alert" gap={4} mt="xs" px="sm">
      <Text size="sm" className="break-words">
        {text} {link}
      </Text>
      {children}
    </Stack>
  )
}

function CheckoutBusy({ refusal }: { refusal: RefusalOf<'checkoutBusy'> }): React.JSX.Element {
  const openConversation = useOpenConversation()
  const { error, run } = useConversationAction()
  const open = async (): Promise<void> => {
    const reply = await run({ action: 'read', conversationId: refusal.conversation.id })
    if (reply?.conversation) openConversation(reply.conversation)
  }
  return (
    <RefusalNotice
      text={describeSendRefusal(refusal)}
      link={<TextLink onClick={() => void open()}>Open Conversation</TextLink>}
    >
      {error && (
        <Text size="sm" className="!text-danger">
          {error}
        </Text>
      )}
    </RefusalNotice>
  )
}

function LocalChanges({ refusal }: { refusal: RefusalOf<'localChanges'> }): React.JSX.Element {
  return (
    <RefusalNotice text={describeSendRefusal(refusal)} link={<OpenChangesLink />}>
      {refusal.files.length > 0 && (
        <ul
          aria-label="Files with local changes"
          className="max-h-24 list-disc overflow-y-auto pl-5 text-sm text-foreground-secondary"
        >
          {refusal.files.map((file) => (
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
  refusal,
  onContinue,
  onSwitch,
  onCancel
}: BranchAnswers & { refusal: RefusalOf<'confirmBranch'> }): React.JSX.Element {
  const { currentBranch, branch, canContinue } = refusal
  return (
    <DialogFrame title="Checkout changed" size="lg" onClose={onCancel}>
      <Stack gap="md">
        <Text className="break-words">{describeSendRefusal(refusal)}</Text>
        <Group gap="xs">
          {canContinue && (
            <Button className={buttonClass} maw="100%" onClick={onContinue}>
              {currentBranch ? `Continue on ${currentBranch}` : 'Continue without a branch'}
            </Button>
          )}
          {branch && (
            <Button
              className={canContinue ? secondaryClass : buttonClass}
              maw="100%"
              onClick={onSwitch}
            >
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
      return <CheckoutBusy refusal={refusal} />
    case 'localChanges':
      return <LocalChanges refusal={refusal} />
    case 'confirmBranch':
      return refusal.moved ? (
        <MovedCheckout refusal={refusal} {...answers} />
      ) : (
        <ConfirmationModal
          title="Switch branch"
          text={describeSendRefusal(refusal)}
          confirmLabel="Switch and send"
          onConfirm={answers.onSwitch}
          onCancel={answers.onCancel}
        />
      )
  }
}
