import type { TerminalSessionInfo } from '../../shared/terminal.ts'

type Activity = Pick<TerminalSessionInfo, 'state' | 'title' | 'command'>

// Keep only an unfinished OSC sequence, including a possible split ESC ] or ESC \.
export function terminalMarks(): (data: string, current: Activity) => Activity {
  let tail = ''
  return (data: string, current: Activity): Activity => {
    const text = tail + data
    tail = ''
    let next = current
    let offset = 0
    while (offset < text.length) {
      const start = text.indexOf('\x1b]', offset)
      if (start < 0) {
        if (text.endsWith('\x1b')) tail = '\x1b'
        break
      }
      // eslint-disable-next-line no-control-regex -- OSC ends with BEL or a string terminator.
      const end = /[\x07\x1b\x9c]/g
      end.lastIndex = start + 2
      const match = end.exec(text)
      if (!match || (match[0] === '\x1b' && match.index === text.length - 1)) {
        if (text.length - start <= 4096) tail = text.slice(start)
        break
      }
      offset = match.index + 1
      if (match[0] === '\x1b' && text[offset] !== '\\') {
        offset = match.index
        continue
      }
      if (match.index - start > 4096) continue
      const mark = text.slice(start + 2, match.index)
      if (/^[02];/.test(mark)) next = { ...next, title: mark.slice(2).trim() }
      else if (/^133;A(?:;|$)/.test(mark)) next = { ...next, state: 'idle', command: undefined }
      else if (/^133;C(?:;|$)/.test(mark))
        next = { ...next, state: 'busy', command: /^133;C;cubit=(.+)$/.exec(mark)?.[1] }
    }
    return next
  }
}
