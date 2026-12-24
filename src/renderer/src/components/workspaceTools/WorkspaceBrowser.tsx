import { ActionIcon, Button, Group, Stack, Text, TextInput } from '@mantine/core'
import { ArrowLeftIcon, ArrowRightIcon, ArrowClockwiseIcon } from '@phosphor-icons/react'
import type { WebviewTag } from 'electron'
import { createElement, useEffect, useRef, useState } from 'react'

interface BrowserHistory {
  ready: boolean
  back: boolean
  forward: boolean
}

interface BrowserActionDefinition {
  label: string
  icon: typeof ArrowLeftIcon
  disabled: boolean
  run: () => void
}

function useBrowserEvents({
  onUrl,
  onError,
  onHistory,
  view
}: {
  onUrl: (url: string) => void
  onError: (message: string) => void
  view: React.RefObject<WebviewTag | null>
  onHistory: (history: BrowserHistory) => void
}): void {
  useEffect(() => {
    const browser = view.current
    if (!browser) return
    const ready = (): void =>
      onHistory({ ready: true, back: browser.canGoBack(), forward: browser.canGoForward() })
    const loading = (): void => onHistory({ ready: false, back: false, forward: false })
    const navigate = (event: Electron.DidNavigateEvent): void => {
      onUrl(event.url)
      ready()
    }
    const fail = (event: Electron.DidFailLoadEvent): void => {
      if (event.isMainFrame && event.errorCode !== -3) onError(event.errorDescription)
    }
    browser.addEventListener('dom-ready', ready)
    browser.addEventListener('did-start-loading', loading)
    browser.addEventListener('did-stop-loading', ready)
    browser.addEventListener('did-navigate', navigate)
    browser.addEventListener('did-fail-load', fail)
    return () => {
      browser.removeEventListener('dom-ready', ready)
      browser.removeEventListener('did-start-loading', loading)
      browser.removeEventListener('did-stop-loading', ready)
      browser.removeEventListener('did-navigate', navigate)
      browser.removeEventListener('did-fail-load', fail)
    }
  }, [onUrl, onError, onHistory, view])
}

function BrowserPage({
  url,
  onUrl,
  onError,
  onHistory,
  view
}: {
  url: string
  onUrl: (url: string) => void
  onError: (message: string) => void
  onHistory: (history: BrowserHistory) => void
  view: React.RefObject<WebviewTag | null>
}): React.JSX.Element {
  useBrowserEvents({ onUrl, onError, onHistory, view })
  return createElement('webview', {
    ref: view,
    src: url,
    partition: 'supporting-browser',
    className: 'block h-[32rem] w-full min-w-0 bg-background',
    'aria-label': 'Workspace browser'
  })
}

function BrowserAddress({
  address,
  onAddress,
  onNavigate
}: {
  address: string
  onAddress: (address: string) => void
  onNavigate: (event: React.FormEvent) => void
}): React.JSX.Element {
  return (
    <form onSubmit={onNavigate}>
      <Group gap="xs" wrap="nowrap">
        <TextInput
          spellCheck={false}
          aria-label="Browser address"
          placeholder="http://localhost:3000"
          className="min-w-0 flex-1"
          size="xs"
          value={address}
          onChange={(event) => onAddress(event.currentTarget.value)}
        />
        <Button
          type="submit"
          size="compact-xs"
          className="!bg-background !text-foreground"
          disabled={!address.trim()}
        >
          Go
        </Button>
      </Group>
    </form>
  )
}

function BrowserAction({
  label,
  icon: Icon,
  disabled,
  onClick
}: {
  label: string
  icon: typeof ArrowLeftIcon
  disabled: boolean
  onClick: () => void
}): React.JSX.Element {
  return (
    <ActionIcon
      aria-label={label}
      className="sidebar-button"
      disabled={disabled}
      variant="subtle"
      onClick={onClick}
    >
      <Icon aria-hidden size={16} />
    </ActionIcon>
  )
}

function browserActions(
  view: React.RefObject<WebviewTag | null>,
  history: BrowserHistory,
  onReload: () => void
): BrowserActionDefinition[] {
  return [
    {
      label: 'Browser back',
      disabled: !history.back,
      icon: ArrowLeftIcon,
      run: () => {
        if (view.current?.canGoBack()) view.current.goBack()
      }
    },
    {
      label: 'Browser forward',
      disabled: !history.forward,
      icon: ArrowRightIcon,
      run: () => {
        if (view.current?.canGoForward()) view.current.goForward()
      }
    },
    {
      label: 'Reload browser',
      disabled: !history.ready,
      icon: ArrowClockwiseIcon,
      run: () => {
        onReload()
        view.current?.reload()
      }
    }
  ]
}

function BrowserActions({
  view,
  history,
  onReload
}: {
  view: React.RefObject<WebviewTag | null>
  history: BrowserHistory
  onReload: () => void
}): React.JSX.Element {
  const actions = browserActions(view, history, onReload)
  return (
    <Group gap="xs">
      {actions.map(({ label, icon: Icon, run, disabled }) => (
        <BrowserAction key={label} label={label} icon={Icon} disabled={disabled} onClick={run} />
      ))}
    </Group>
  )
}

function BrowserContent({
  error,
  url,
  onUrl,
  onError,
  onHistory,
  view
}: {
  error: string | null
  url: string
  onUrl: (url: string) => void
  onError: (error: string) => void
  onHistory: (history: BrowserHistory) => void
  view: React.RefObject<WebviewTag | null>
}): React.JSX.Element {
  return (
    <>
      {' '}
      {error && (
        <Text role="alert" size="sm">
          {error}
        </Text>
      )}
      {url ? (
        <BrowserPage url={url} onUrl={onUrl} onError={onError} onHistory={onHistory} view={view} />
      ) : (
        <Text size="sm">Open your local app or an HTTP/HTTPS page.</Text>
      )}
    </>
  )
}

function browserTarget(address: string): string | null {
  try {
    const target = new URL(address.includes('://') ? address : `http://${address}`)
    return ['http:', 'https:'].includes(target.protocol) && !target.username && !target.password
      ? target.href
      : null
  } catch {
    return null
  }
}

export function WorkspaceBrowser({ initialUrl = '' }: { initialUrl?: string }): React.JSX.Element {
  const [address, setAddress] = useState(initialUrl)
  const [url, setUrl] = useState(initialUrl)
  const [error, setError] = useState<string | null>(null)
  const [history, setHistory] = useState<BrowserHistory>({
    ready: false,
    back: false,
    forward: false
  })
  const view = useRef<WebviewTag>(null)
  const navigate = (event: React.FormEvent): void => {
    event.preventDefault()
    const target = browserTarget(address)
    if (target) {
      setError(null)
      setUrl(target)
    } else setError('Enter an HTTP or HTTPS address.')
  }
  return (
    <Stack gap="xs">
      <BrowserAddress address={address} onAddress={setAddress} onNavigate={navigate} />
      <BrowserActions view={view} history={history} onReload={() => setError(null)} />
      <BrowserContent
        error={error}
        url={url}
        onUrl={setAddress}
        onError={setError}
        onHistory={setHistory}
        view={view}
      />
    </Stack>
  )
}
