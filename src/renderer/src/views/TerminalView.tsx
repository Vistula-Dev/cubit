import { Paper, Select, Stack, Text, Title } from '@mantine/core'
import type { WorkItem } from '@renderer/models/WorkItem'
import { Terminal } from '@xterm/xterm'
import '@xterm/xterm/css/xterm.css'
import { useEffect, useMemo, useRef } from 'react'
import { useTabValue } from '../components/tabContext'
import { useSettings } from '../utils/useSettings'
import { getCurrentWorkItemTimeline } from '../../../shared/workItemTimeline'

function useWorkItemTerminal(workItem: WorkItem): React.RefObject<HTMLDivElement | null> {
  const host = useRef<HTMLDivElement>(null)
  const terminalRef = useRef<Terminal | null>(null)
  const {
    reply: { settings }
  } = useSettings()
  const workItemId = workItem.id

  useEffect(() => {
    if (!host.current) return
    const style = getComputedStyle(document.documentElement)
    const terminal = new Terminal({
      cols: 100,
      rows: 24,
      cursorBlink: true,
      theme: {
        background: style.getPropertyValue('--color-background').trim(),
        foreground: style.getPropertyValue('--color-foreground').trim()
      }
    })
    terminalRef.current = terminal
    terminal.open(host.current)
    let current = true
    let sessionId: string | undefined
    let line = ''
    let busy = false
    const prompt = (): void => terminal.write('\r\n$ ')
    const unsubscribe = window.api.terminal.onEvent((event) => {
      if (event.sessionId !== sessionId) return
      terminal.write(event.data.replace(/\r?\n/g, '\r\n'))
      if (event.finished) {
        busy = false
        prompt()
      }
    })
    const disposable = terminal.onData((data) => {
      if (!sessionId) return
      if (busy) {
        void window.api.terminal.request({ action: 'input', sessionId, data })
        return
      }
      if (data === '\r') {
        const command = line
        line = ''
        terminal.write('\r\n')
        if (!command.trim()) return prompt()
        busy = true
        void window.api.terminal
          .request({ action: 'execute', sessionId, command })
          .then((reply) => {
            if (!reply.ok) {
              terminal.write(`${reply.error}\r\n`)
              busy = false
              prompt()
            }
          })
        return
      }
      if (data === '\u007f') {
        if (line) {
          line = line.slice(0, -1)
          terminal.write('\b \b')
        }
        return
      }
      if (data >= ' ' && data !== '\u007f') {
        line += data
        terminal.write(data)
      }
    })
    const resize = terminal.onResize(({ cols, rows }) => {
      if (sessionId)
        void window.api.terminal.request({
          action: 'resize',
          sessionId,
          columns: cols,
          rows
        })
    })
    void window.api.terminal.request({ action: 'open', workItemId }).then((reply) => {
      if (!current) {
        if (reply.ok && reply.sessionId)
          void window.api.terminal.request({ action: 'close', sessionId: reply.sessionId })
        return
      }
      if (!reply.ok || !reply.sessionId) {
        terminal.write(reply.ok ? 'Terminal could not open.' : reply.error)
        return
      }
      sessionId = reply.sessionId
      terminal.write(`Work Item Workspace: ${reply.workingDirectory ?? ''}`)
      prompt()
    })
    return () => {
      current = false
      unsubscribe()
      disposable.dispose()
      resize.dispose()
      if (sessionId) void window.api.terminal.request({ action: 'close', sessionId })
      terminal.dispose()
      terminalRef.current = null
    }
  }, [workItemId])

  useEffect(() => {
    if (terminalRef.current)
      terminalRef.current.options = {
        fontFamily: settings['terminal.fontFamily'],
        fontSize: settings['terminal.fontSize'],
        cursorBlink: settings['terminal.cursorBlink'],
        scrollback: settings['terminal.scrollback']
      }
  }, [settings, workItemId])

  return host
}

export function WorkItemTerminal({ workItem }: { workItem: WorkItem }): React.JSX.Element {
  const host = useWorkItemTerminal(workItem)
  return <div aria-label={`${workItem.name} terminal`} className="h-[32rem] p-2" ref={host} />
}

export function TerminalView({ workItems }: { workItems: WorkItem[] }): React.JSX.Element {
  const available = useMemo(
    () =>
      workItems.filter(
        ({ lifecycleState, timeline }) =>
          (lifecycleState === 'implementation_complete' || lifecycleState === 'checks_failed') &&
          getCurrentWorkItemTimeline(timeline).at(-1)?.type === 'checks_complete'
      ),
    [workItems]
  )
  const [selectedId, setSelectedId] = useTabValue<string | null>('terminal-work-item', null)
  const selected = available.find(({ id }) => id === selectedId) ?? available[0]

  if (!selected)
    return <Text c="dimmed">A terminal becomes available after Implementation checks finish.</Text>

  return (
    <Stack>
      <Title order={2}>Terminal</Title>
      <Select
        data={available.map(({ id, name }) => ({ label: name, value: id }))}
        label="Work Item"
        onChange={setSelectedId}
        value={selected.id}
      />
      <Paper className="overflow-hidden bg-background" withBorder>
        <WorkItemTerminal key={selected.id} workItem={selected} />
      </Paper>
    </Stack>
  )
}
