import { homedir } from 'node:os'

const secretField =
  /(?:api[_-]?key|secret[_-]?access[_-]?key|access[_-]?key(?:[_-]?id)?|access[_-]?token|refresh[_-]?token|token|secret|password|passwd|authorization|cookie|private[_-]?key|client[_-]?secret|credentials?)$/i
const assignment =
  /((?:\b[\w-]{0,80}(?:api[_-]?key|secret[_-]?access[_-]?key|access[_-]?key(?:[_-]?id)?|access[_-]?token|refresh[_-]?token|token|secret|password|passwd|client[_-]?secret|authorization|cookie)["']?)\s*[:=]\s*)(?:"(?:\\.|[^"\\\r\n])*"|'(?:\\.|[^'\\\r\n])*'|`(?:\\.|[^`\\])*`|[^\s,;\r\n}]+)/gi

/** Removes credentials, email addresses and the names of home directories. */
export function redactText(text: string): string {
  return (
    text
      // Omit the whole line rather than partially decoding nested serialized credentials.
      .replace(
        /^.*\\+["'][\w-]{0,80}(?:password|passwd|token|secret|api[_-]?key|access[_-]?key(?:[_-]?id)?|authorization|cookie|private[_-]?key|credentials?)\\+["']\s*[:=]\s*.*$/gim,
        '[REDACTED: line contains serialized credentials]'
      )
      .replace(
        /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g,
        '[REDACTED PRIVATE KEY]'
      )
      .replace(assignment, '$1[REDACTED]')
      .replace(
        /(\b(?:authorization|proxy-authorization|cookie|set-cookie)\s*:\s*)[^\r\n]+/gi,
        '$1[REDACTED]'
      )
      .replace(
        /((?:--)(?:api-key|token|password|secret)\s+)(?:"[^"]*"|'[^']*'|\S+)/gi,
        '$1[REDACTED]'
      )
      .replace(/\b(Bearer|Basic)\s+[A-Za-z0-9._~+/-]+=*/gi, '$1 [REDACTED]')
      .replace(
        /\b(?:sk-(?:proj-)?[A-Za-z0-9_-]{16,}|gh[pousr]_[A-Za-z0-9_]{16,}|github_pat_[A-Za-z0-9_]{16,}|glpat-[A-Za-z0-9_-]{16,}|AKIA[A-Z0-9]{16})\b/g,
        '[REDACTED TOKEN]'
      )
      .replace(/\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b/g, '[REDACTED TOKEN]')
      .replace(/(https?:\/\/)[^\s/@]+(?::[^\s/@]*)?@/gi, '$1[REDACTED]@')
      .replace(
        /[A-Z0-9.!#$%&'*+/=?^_`{|}~-]{1,64}@[A-Z0-9](?:[A-Z0-9.-]{0,253}[A-Z0-9])?\.[A-Z]{2,}/gi,
        '[REDACTED EMAIL]'
      )
      .replaceAll(homedir(), '[USER HOME]')
      .replace(/[A-Z]:[\\/]+Users[\\/]+[^\\/\r\n"'<>]+/gi, '[USER HOME]')
      .replace(/\/(?:home|Users)\/[^/\r\n"'<>]+/g, '[USER HOME]')
  )
}

/** Bound the sanitized snapshot independently of authoritative source data. */
export function redactDiagnostic(value: unknown): unknown {
  let remaining = 2_000_000
  let nodes = 30_000
  const visit = (input: unknown, depth: number): unknown => {
    if (--nodes < 0 || remaining <= 0 || depth > 40) return '[truncated: report limit]'
    if (typeof input === 'string') {
      if (input.length > 1_000_000) return '[truncated: oversized text omitted before redaction]'
      const limit = Math.min(remaining, 200_000)
      // Redact before truncation so a cut through a credential cannot expose its prefix.
      const text = redactText(input)
      remaining -= Math.min(limit, text.length)
      return text.length > limit ? `${text.slice(0, limit)}[truncated: text limit]` : text
    }
    if (Array.isArray(input)) {
      const values: unknown[] = []
      for (const element of input) {
        if (nodes <= 0 || remaining <= 0) {
          values.push('[truncated: report limit]')
          break
        }
        values.push(visit(element, depth + 1))
      }
      return values
    }
    if (input && typeof input === 'object') {
      const values: Record<string, unknown> = Object.create(null)
      for (const [key, element] of Object.entries(input)) {
        if (nodes <= 0 || remaining <= 0) {
          values['[truncated]'] = 'report limit'
          break
        }
        const safeKey = redactText(key).slice(0, 500)
        remaining -= safeKey.length
        values[safeKey] =
          secretField.test(key) || /^(?:env|environment|environmentVariables)$/i.test(key)
            ? '[REDACTED]'
            : visit(element, depth + 1)
      }
      return values
    }
    return input ?? null
  }
  return visit(value, 0)
}
