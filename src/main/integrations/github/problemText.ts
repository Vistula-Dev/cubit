import { contextChipMaxBytes } from '../../../shared/contextChips.ts'
import { redactText } from '../../diagnostics/redact.ts'

/** Leaves room in the chip for a comment of the user. */
const maxTextBytes = contextChipMaxBytes - 4096
const maxLogCharacters = 1_000_000
const omittedLog = '[Earlier lines of the log were left out.]\n'

/**
 * The output of the step that failed, which GitHub Actions ends with an error line. The log does not
 * name its steps, so the time the step ended, to the second, tells it from later ones.
 */
function failingStep(log: string, failedAt: string | null): string {
  const stamped = log
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .map((line) => {
      const [stamp = '', time = ''] = /^(\d{4}-\d{2}-\d{2}T[\d:]{8})[\d.]*Z ?/.exec(line) ?? []
      return { time, text: line.slice(stamp.length) }
    })
  const lines = stamped.map(({ text }) => text)
  const error = stamped.findLastIndex(
    ({ time, text }) =>
      text.startsWith('##[error]') && (!failedAt || time <= failedAt.slice(0, time.length))
  )
  const end = error < 0 ? lines.length : error + 1
  const start = lines.slice(0, end).findLastIndex((line) => line.startsWith('##[group]Run '))
  return lines.slice(Math.max(0, start), end).join('\n')
}

/** Removes colors and other control characters, which an agent cannot read. */
export function plainText(text: string): string {
  return (
    text
      // eslint-disable-next-line no-control-regex
      .replace(/\u001b(?:\[[0-?]*[ -/]*[@-~]|\][^\u0007\u001b]*(?:\u0007|\u001b\\)|[@-Z\\-_])/g, '')
      // eslint-disable-next-line no-control-regex
      .replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '')
      .trimEnd()
  )
}

function keepEnd(text: string): string {
  const bytes = Buffer.from(text)
  if (bytes.length <= maxTextBytes) return text
  const end = bytes.subarray(bytes.length - maxTextBytes + omittedLog.length).toString()
  // The cut can go through a line, and through a character of it.
  return omittedLog + end.slice(end.indexOf('\n') + 1).replace(/^\uFFFD+/, '')
}

export function keepStart(text: string): string {
  const bytes = Buffer.from(text)
  return bytes.length <= maxTextBytes
    ? text
    : `${bytes
        .subarray(0, maxTextBytes - 16)
        .toString()
        .replace(/\uFFFD+$/, '')}…`
}

/** Redacts before shortening, so that a cut cannot leave the end of a secret. */
export function logExcerpt(log: string, failedAt: string | null): string {
  return keepEnd(redactText(plainText(failingStep(log, failedAt)).slice(-maxLogCharacters)))
}
