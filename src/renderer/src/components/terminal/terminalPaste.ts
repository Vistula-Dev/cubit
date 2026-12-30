export interface PasteRequest {
  text: string
  lines: number
  accept: (asOneLine: boolean) => void
}

const lineBreak = /\r\n?|\n/g

export function terminalPaste(
  text: string,
  bracketed: boolean,
  ask: ((request: PasteRequest) => void) | undefined,
  send: (text: string) => void
): void {
  if (ask && !bracketed) {
    const breaks = text.match(lineBreak)?.length ?? 0
    const lines = breaks + (/[\r\n]$/.test(text) ? 0 : 1)
    if (lines > 1) {
      ask({
        text,
        lines,
        accept: (asOneLine) => send(asOneLine ? text.replace(lineBreak, ' ') : text)
      })
      return
    }
  }
  send(text)
}
