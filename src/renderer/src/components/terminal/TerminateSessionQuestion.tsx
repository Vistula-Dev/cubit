import type { TerminalSessionInfo } from '../../../../shared/terminal'
import { ConfirmationModal } from '../ConfirmationModal'

export interface TerminateSessionQuestionProps {
  session: Pick<TerminalSessionInfo, 'state' | 'shell' | 'title' | 'command'>
  onConfirm: () => void
  onCancel: () => void
}

export function TerminateSessionQuestion({
  session,
  onConfirm,
  onCancel
}: TerminateSessionQuestionProps): React.JSX.Element {
  const name = session.command || session.title || session.shell.name
  return (
    <ConfirmationModal
      title="Terminate session?"
      destructive
      confirmLabel="Terminate session"
      text={
        session.state === 'busy'
          ? `"${name}" is running. Terminating this session will stop it.`
          : `A command may still be running in "${name}".`
      }
      onConfirm={onConfirm}
      onCancel={onCancel}
    />
  )
}
