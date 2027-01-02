import { useContext } from 'react'
import { Button, Group, Loader, Modal, Stack, Text, Textarea } from '@mantine/core'
import type { ConversationModelTarget } from '../../../../../shared/modelTargets'
import {
  canDraftFromReview,
  type ReviewChangeRequestReason
} from '../../../../../shared/workItems/review'
import { buttonClass, inputClasses, secondaryClass } from '../../controlClasses'
import { modelTargetName } from '../../modelTargets/modelTargetName'
import { useModelTargets } from '../../modelTargets/useModelTargets'
import { UndoContext } from '../../undo/useUndo'
import { useOpenConversation } from '../conversationNavigationContext'
import { ChangeRequestContext } from './ChangeRequestContext'
import { CHANGE_REQUEST_MAX_LENGTH, type ChangeRequestController } from './ChangeRequestController'
import {
  useChangeRequestDraft,
  useChangeRequestText,
  type ChangeRequestControlsSnapshot,
  type ChangeRequestDraftOwner
} from './useChangeRequestDraft'

export interface ChangeRequestDialogProps {
  owner: ChangeRequestDraftOwner
  reviewTarget: ConversationModelTarget | null
  reasons: readonly ReviewChangeRequestReason[]
  failedCheckNames: readonly string[]
  onClose: () => void
}

function describeReason(
  reason: ReviewChangeRequestReason,
  failedCheckNames: readonly string[]
): string {
  switch (reason) {
    case 'findings':
      return 'Reviewer found required changes.'
    case 'failedChecks':
      return failedCheckNames.length === 1
        ? `Automated check failed: ${failedCheckNames[0]}.`
        : failedCheckNames.length > 1
          ? `Automated checks failed: ${failedCheckNames.join(', ')}.`
          : 'An automated check failed.'
    case 'pullRequestConflict':
      return 'Pull request has merge conflicts.'
    case 'pullRequestCheck':
      return 'A GitHub check of the pull request failed.'
    case 'pullRequestBehind':
      return 'The pull request is behind its target branch.'
  }
}

function ChangeRequestReasons({
  reasons,
  failedCheckNames
}: {
  reasons: readonly ReviewChangeRequestReason[]
  failedCheckNames: readonly string[]
}): React.JSX.Element | null {
  if (reasons.length === 0) return null
  return (
    <Stack
      gap={4}
      className="rounded border border-foreground-secondary/30 bg-background-secondary px-3 py-2"
    >
      {reasons.map((reason) => (
        <Text key={reason} size="sm" className="!text-foreground">
          {describeReason(reason, failedCheckNames)}
        </Text>
      ))}
    </Stack>
  )
}

function DraftComparisonNotice({
  draft,
  sending,
  onReplace,
  onAppend,
  onDismiss
}: {
  draft: string
  sending: boolean
  onReplace: () => void
  onAppend: () => void
  onDismiss: () => void
}): React.JSX.Element {
  return (
    <Stack
      gap="xs"
      role="status"
      className="rounded border border-foreground-secondary/40 bg-background-secondary p-3"
    >
      <Text size="sm" fw={600} className="!text-foreground">
        Draft from findings is ready
      </Text>
      <Text size="xs" className="!text-foreground-secondary">
        You already have text in the editor. Choose whether to replace it or add the draft below.
      </Text>
      <pre className="max-h-36 overflow-y-auto whitespace-pre-wrap rounded border border-foreground-secondary/20 bg-background p-2 text-xs text-foreground">
        {draft}
      </pre>
      <Group justify="flex-end" gap="xs">
        <Button size="xs" className={secondaryClass} disabled={sending} onClick={onDismiss}>
          Dismiss
        </Button>
        <Button size="xs" className={secondaryClass} disabled={sending} onClick={onAppend}>
          Add below
        </Button>
        <Button size="xs" className={buttonClass} disabled={sending} onClick={onReplace}>
          Replace
        </Button>
      </Group>
    </Stack>
  )
}

function DraftFromFindingsAction({
  controls,
  available,
  onStart,
  onStop
}: {
  controls: ChangeRequestControlsSnapshot
  available: boolean
  onStart: () => void
  onStop: () => void
}): React.JSX.Element {
  if (!controls.drafting) {
    return (
      <Button
        size="xs"
        className={secondaryClass}
        disabled={controls.sending || !available}
        onClick={onStart}
      >
        Draft from findings
      </Button>
    )
  }
  return (
    <>
      <Button
        size="xs"
        className={secondaryClass}
        loading={controls.stoppingDraft}
        disabled={controls.stoppingDraft}
        onClick={onStop}
      >
        Stop drafting
      </Button>
      <Loader size="xs" color="var(--color-foreground)" aria-hidden />
      <Text size="xs" role="status" className="!text-foreground-secondary">
        Drafting from findings…
      </Text>
    </>
  )
}

function DraftFromFindingsBar({
  controls,
  available,
  reviewModelLabel,
  onStart,
  onStop
}: {
  controls: ChangeRequestControlsSnapshot
  available: boolean
  reviewModelLabel: string
  onStart: () => void
  onStop: () => void
}): React.JSX.Element {
  return (
    <Stack gap={6}>
      <Group justify="space-between" align="center" wrap="wrap" gap="xs">
        <Group gap="xs">
          <DraftFromFindingsAction
            controls={controls}
            available={available}
            onStart={onStart}
            onStop={onStop}
          />
        </Group>
        <Text size="xs" className="!text-foreground-secondary">
          {available
            ? `Drafting reads only and uses the Review model (${reviewModelLabel}).`
            : 'The Review has no findings to draft from.'}
        </Text>
      </Group>
      {controls.draftNotice && (
        <Text size="xs" role="status" className="!text-foreground-secondary">
          {controls.draftNotice}
        </Text>
      )}
      {controls.draftError && (
        <Text size="sm" role="alert" className="text-danger">
          {controls.draftError}
        </Text>
      )}
    </Stack>
  )
}

function ChangeRequestEditor({
  controller,
  sending
}: {
  controller: ChangeRequestController
  sending: boolean
}): React.JSX.Element {
  const text = useChangeRequestText(controller)
  return (
    <Stack gap={4}>
      <Textarea
        label="Change request"
        placeholder="Describe the changes Implementation should make…"
        value={text}
        onChange={(event) => controller.setText(event.currentTarget.value)}
        disabled={sending}
        autosize
        minRows={8}
        maxRows={16}
        maxLength={CHANGE_REQUEST_MAX_LENGTH}
        classNames={{
          ...inputClasses,
          input: `${inputClasses.input} !py-3 placeholder:!text-foreground-secondary`
        }}
      />
      <Text size="xs" className="!text-foreground-secondary">
        Sends to Implementation, same model, can edit this worktree. Review starts again after you
        accept the new changes.
      </Text>
    </Stack>
  )
}

function ChangeRequestDialogFooter({
  controls,
  onDiscard,
  onClose,
  onSend
}: {
  controls: ChangeRequestControlsSnapshot
  onDiscard: () => void
  onClose: () => void
  onSend: () => void
}): React.JSX.Element {
  return (
    <Group justify="space-between" align="center" wrap="wrap" gap="xs">
      <Button
        className={secondaryClass}
        disabled={controls.sending || controls.drafting || !controls.hasDraftContent}
        onClick={onDiscard}
      >
        Discard
      </Button>
      <Group gap="xs">
        <Button className={secondaryClass} disabled={controls.sending} onClick={onClose}>
          Close
        </Button>
        <Button
          className={buttonClass}
          loading={controls.sending}
          disabled={controls.sending || controls.drafting || !controls.hasText}
          onClick={onSend}
        >
          Send to Implementation
        </Button>
      </Group>
    </Group>
  )
}

function ChangeRequestBody({
  controller,
  controls,
  reviewModelLabel,
  reasons,
  failedCheckNames,
  onDiscard,
  onClose,
  onSend
}: {
  controller: ChangeRequestController
  controls: ChangeRequestControlsSnapshot
  reviewModelLabel: string
  reasons: readonly ReviewChangeRequestReason[]
  failedCheckNames: readonly string[]
  onDiscard: () => void
  onClose: () => void
  onSend: () => void
}): React.JSX.Element {
  return (
    <Stack gap="sm">
      <ChangeRequestReasons reasons={reasons} failedCheckNames={failedCheckNames} />
      <Text size="xs" className="!text-foreground-secondary">
        Requesting changes hands the work to the implementer and repeats the Review. Asking the
        reviewer to edit is quicker, but the reviewer then judges its own edit.
      </Text>
      <DraftFromFindingsBar
        controls={controls}
        available={canDraftFromReview(reasons)}
        reviewModelLabel={reviewModelLabel}
        onStart={() => void controller.startDrafting()}
        onStop={() => void controller.stopDrafting()}
      />
      {controls.pendingGeneratedDraft && (
        <DraftComparisonNotice
          draft={controls.pendingGeneratedDraft}
          sending={controls.sending}
          onReplace={() => controller.acceptGeneratedDraft('replace')}
          onAppend={() => controller.acceptGeneratedDraft('append')}
          onDismiss={controller.dismissGeneratedDraft}
        />
      )}
      <ChangeRequestContext
        controller={controller}
        context={controls.context}
        disabled={controls.sending}
      />
      <ChangeRequestEditor controller={controller} sending={controls.sending} />
      {controls.saveState === 'failed' && (
        <Text size="xs" role="alert" className="text-danger">
          Draft could not be saved locally.
        </Text>
      )}
      {controls.sendError && (
        <Text size="sm" role="alert" className="text-danger">
          {controls.sendError}
        </Text>
      )}
      <ChangeRequestDialogFooter
        controls={controls}
        onDiscard={onDiscard}
        onClose={onClose}
        onSend={onSend}
      />
    </Stack>
  )
}

function useReviewModelLabel(target: ConversationModelTarget | null): string {
  const targets = useModelTargets()
  if (!target) return 'Review model'
  const available = targets.find(
    (item) => item.providerId === target.providerId && item.modelId === target.modelId
  )
  return available ? modelTargetName(available) : target.modelId
}

function useChangeRequestDialogActions(
  controller: ChangeRequestController,
  sending: boolean,
  onClose: () => void
): {
  handleClose: () => void
  handleDiscard: () => Promise<void>
  handleSend: () => Promise<void>
} {
  const openConversation = useOpenConversation()
  const performUndoable = useContext(UndoContext)
  const handleClose = (): void => {
    if (sending) return
    void controller.flush()
    onClose()
  }
  const handleDiscard = async (): Promise<void> => {
    const { text, context, hasDraft } = controller.getSnapshot()
    if (performUndoable && hasDraft) {
      await performUndoable({
        message: 'Change request draft discarded.',
        seconds: 30,
        run: async () => {
          await controller.discard()
          return null
        },
        undo: async () => {
          await controller.restore({ text, context })
          return null
        }
      })
    } else {
      await controller.discard()
    }
    onClose()
  }
  const handleSend = async (): Promise<void> => {
    const conversation = await controller.send()
    if (!conversation) return
    onClose()
    openConversation(conversation)
  }
  return { handleClose, handleDiscard, handleSend }
}

export function ChangeRequestDialog({
  owner,
  reviewTarget,
  reasons,
  failedCheckNames,
  onClose
}: ChangeRequestDialogProps): React.JSX.Element {
  const { controller, controls } = useChangeRequestDraft(owner)
  const reviewModelLabel = useReviewModelLabel(reviewTarget)
  const { handleClose, handleDiscard, handleSend } = useChangeRequestDialogActions(
    controller,
    controls.sending,
    onClose
  )
  return (
    <Modal
      opened
      size="lg"
      title="Request changes"
      onClose={handleClose}
      closeOnEscape={!controls.sending}
      closeOnClickOutside={!controls.sending}
      withCloseButton={!controls.sending}
      styles={{ close: { color: 'var(--color-foreground)' } }}
    >
      <ChangeRequestBody
        controller={controller}
        controls={controls}
        reviewModelLabel={reviewModelLabel}
        reasons={reasons}
        failedCheckNames={failedCheckNames}
        onDiscard={() => void handleDiscard()}
        onClose={handleClose}
        onSend={() => void handleSend()}
      />
    </Modal>
  )
}
