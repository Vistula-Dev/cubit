import { Button } from '@mantine/core'
import { useState } from 'react'
import type {
  ConversationPermission,
  ConversationTurn,
  SendRefusal as Refusal
} from '../../../../shared/conversations'
import { changedFileSections } from '../../utils/diffExpansion'
import { ConfirmationModal } from '../ConfirmationModal'
import { secondaryClass } from '../controlClasses'
import { SendRefusal } from './composer/SendRefusal'
import type { MessageBranch } from './composer/useMessageBranch'
import type { ConversationController } from './useConversation'

interface RetryProps {
  conversationId: string
  turn: ConversationTurn
  disabled: boolean
  git: MessageBranch | null
  permission: ConversationPermission
  retry: ConversationController['retryTurn']
}

interface RetryControls {
  refusal: Refusal | null
  sending: boolean
  submit: (choice?: 'continue' | 'switch') => Promise<void>
  cancel: () => void
}

function useRetry({ conversationId, turn, git, permission, retry }: RetryProps): RetryControls {
  const [refusal, setRefusal] = useState<Refusal | null>(null)
  const [sending, setSending] = useState(false)
  const submit = async (choice?: 'continue' | 'switch'): Promise<void> => {
    const answer = choice && refusal?.kind === 'confirmBranch' ? refusal : null
    const branch = answer
      ? choice === 'continue'
        ? answer.currentBranch
        : answer.branch
      : git?.branch
    setSending(true)
    setRefusal(null)
    const failure = await retry({
      action: 'retryTurn',
      conversationId,
      turnId: turn.id,
      permission,
      confirmChanges: turn.diff === undefined ? 'unknown' : turn.diff ? 'changed' : undefined,
      branch: branch || undefined,
      checkoutBranch: answer?.currentBranch ?? git?.context?.currentBranch,
      confirmUnownedBranch: !!answer
    })
    setSending(false)
    if (failure?.refusal) setRefusal(failure.refusal)
    else if (failure) git?.reload()
  }
  return { sending, submit, refusal, cancel: () => setRefusal(null) }
}

function changeWarning(diff: string | undefined): string {
  if (diff === undefined)
    return 'Cubit could not check which files this Turn changed. Any changes stay as they are.'
  const count = changedFileSections(diff).length
  if (count === 0) return 'This Turn made no file changes.'
  if (count === 1) return 'This Turn already changed 1 file. It stays as it is.'
  return `This Turn already changed ${count} files. They stay as they are.`
}

export function TryAgainAction(props: RetryProps): React.JSX.Element {
  const { turn, disabled } = props
  const [confirming, setConfirming] = useState(false)
  const { sending, submit, refusal, cancel } = useRetry(props)
  return (
    <div className="mt-2">
      <Button
        className={secondaryClass}
        size="xs"
        disabled={disabled || sending}
        onClick={() => (turn.diff === '' ? void submit() : setConfirming(true))}
      >
        Try again
      </Button>
      {confirming && !disabled && (
        <ConfirmationModal
          title="Try again?"
          text={changeWarning(turn.diff)}
          confirmLabel="Try again"
          onCancel={() => setConfirming(false)}
          onConfirm={() => {
            setConfirming(false)
            void submit()
          }}
        />
      )}
      {refusal && !disabled && (
        <SendRefusal
          refusal={refusal}
          onContinue={() => void submit('continue')}
          onSwitch={() => void submit('switch')}
          onCancel={cancel}
        />
      )}
    </div>
  )
}
