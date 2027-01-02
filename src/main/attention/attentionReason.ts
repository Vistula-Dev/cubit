import { attentionReasonMax } from '../../shared/attention.ts'

/** Shortens a reason to what an attention entry can hold. */
export function attentionReason(text: string): string {
  return text.length > attentionReasonMax ? `${text.slice(0, attentionReasonMax - 1)}…` : text
}
