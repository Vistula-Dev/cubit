import { useMantineColorScheme } from '@mantine/core'
import { useEffect, useEffectEvent, useRef, useState } from 'react'
import { Terminal } from '@xterm/xterm'
import '@xterm/xterm/css/xterm.css'
import { terminalOptions } from '../../models/terminalOptions'
import { useSettings } from '../../components/workbench/useSettings'

export function useGitHubSignInTerminal(onFinished: () => void): {
  host: React.RefObject<HTMLDivElement | null>
  error: string | null
} {
  const host = useRef<HTMLDivElement>(null)
  const [error, setError] = useState<string | null>(null)
  const {
    reply: { settings }
  } = useSettings()
  const { colorScheme } = useMantineColorScheme()
  const active = useRef<Terminal | null>(null)
  const options = useEffectEvent(() => terminalOptions(settings, colorScheme))
  useEffect(() => {
    if (active.current) active.current.options = terminalOptions(settings, colorScheme)
  }, [settings, colorScheme])
  const finished = useEffectEvent(onFinished)
  useEffect(() => {
    if (!host.current) return
    const terminal = new Terminal({ ...options(), cols: 80, rows: 16 })
    active.current = terminal
    terminal.open(host.current)
    let sessionId: string | undefined
    let disposed = false
    const request = window.api.terminal.request
    const unsubscribe = window.api.terminal.onEvent((event) => {
      if (disposed || event.sessionId !== sessionId) return
      terminal.write(event.data)
      if (event.finished) finished()
    })
    const input = terminal.onData((data) => {
      if (sessionId)
        void request({ action: 'input', sessionId, data })
          .then((reply) => {
            if (!disposed && !reply.ok) setError(reply.error)
          })
          .catch(() => {
            if (!disposed)
              setError('Could not send input. Close this dialog and try signing in again.')
          })
    })
    const fit = (): void => {
      const screen = host.current?.querySelector('.xterm-screen')?.getBoundingClientRect()
      if (!screen?.width || !screen.height || !host.current?.clientWidth) return
      const columns = Math.max(
        2,
        Math.min(1000, Math.floor(host.current.clientWidth / (screen.width / terminal.cols)))
      )
      if (columns === terminal.cols) return
      terminal.resize(columns, 16)
      if (sessionId)
        void request({ action: 'resize', sessionId, columns, rows: 16 }).catch(() => undefined)
    }
    const observer = new ResizeObserver(fit)
    observer.observe(host.current)
    void (async () => {
      try {
        const reply = await request({ action: 'githubSignIn' })
        if (!reply.ok) {
          if (!disposed) setError(reply.error)
          return
        }
        sessionId = reply.sessionId
        if (disposed) {
          await request({ action: 'close', sessionId })
          return
        }
        const attached = await request({ action: 'attach', sessionId })
        if (disposed) return
        if (!attached.ok) return setError(attached.error)
        fit()
        terminal.focus()
      } catch {
        if (!disposed)
          setError('Could not start GitHub sign-in. Check that GitHub CLI is installed and retry.')
      }
    })()
    return () => {
      disposed = true
      observer.disconnect()
      unsubscribe()
      input.dispose()
      if (sessionId) void request({ action: 'close', sessionId }).catch(() => undefined)
      active.current = null
      terminal.dispose()
    }
  }, [])
  return { host, error }
}
