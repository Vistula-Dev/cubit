import './assets/main.css'

import {
  Autocomplete,
  colorsTuple,
  createTheme,
  MantineProvider,
  MultiSelect,
  PasswordInput,
  Pill,
  Select,
  Textarea,
  TextInput,
  Tooltip
} from '@mantine/core'
import { Profiler, StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { windowColors } from '../../shared/windowColors'
import App from './App'
import { SettingsProvider } from './components/settings/SettingsProvider'
import { GlobalNoticeHost } from './components/GlobalNoticeStack'
import { DiagnosticNotice } from './components/diagnostics/DiagnosticNotice'
import { installDiagnosticErrors } from './components/diagnostics/diagnosticErrors'
import { TextContextMenu } from './components/TextContextMenu'
import { UndoProvider } from './components/undo/UndoProvider'
import {
  installRendererPerformanceTelemetry,
  recordReactCommit
} from './utils/performanceTelemetry'

installDiagnosticErrors()
installRendererPerformanceTelemetry()

const theme = createTheme({
  black: 'light-dark(var(--color-foreground), var(--color-background))',
  white: 'light-dark(var(--color-background), var(--color-foreground))',
  colors: { dark: colorsTuple('var(--color-background-secondary)') },
  fontFamily: 'var(--font-sans)',
  fontFamilyMonospace: 'var(--font-mono)',
  primaryColor: 'dark',
  components: {
    Pill: Pill.extend({
      classNames: { root: '!bg-background-secondary !text-foreground' }
    }),
    Tooltip: Tooltip.extend({
      vars: () => ({
        tooltip: {
          '--tooltip-bg': 'var(--color-background-secondary)',
          '--tooltip-color': 'var(--color-foreground)'
        }
      })
    }),
    TextInput: TextInput.extend({ defaultProps: { spellCheck: true, autoCorrect: 'off' } }),
    Textarea: Textarea.extend({ defaultProps: { spellCheck: true, autoCorrect: 'off' } }),
    PasswordInput: PasswordInput.extend({
      defaultProps: { spellCheck: false, autoCorrect: 'off' }
    }),
    Select: Select.extend({ defaultProps: { spellCheck: false, autoCorrect: 'off' } }),
    MultiSelect: MultiSelect.extend({ defaultProps: { spellCheck: false, autoCorrect: 'off' } }),
    Autocomplete: Autocomplete.extend({ defaultProps: { spellCheck: false, autoCorrect: 'off' } })
  }
})

const root = createRoot(document.getElementById('root')!)

function render(scheme: keyof typeof windowColors): void {
  const html = document.documentElement
  for (const [name, value] of Object.entries(windowColors[scheme]))
    html.style.setProperty('--window-' + name, value)
  html.dataset.mantineColorScheme = scheme
  html.style.colorScheme = scheme
  root.render(
    <StrictMode>
      <MantineProvider forceColorScheme={scheme} theme={theme}>
        <GlobalNoticeHost>
          <UndoProvider>
            <SettingsProvider>
              <Profiler id="CubitApp" onRender={recordReactCommit}>
                <App />
              </Profiler>
              <DiagnosticNotice />
              <TextContextMenu />
            </SettingsProvider>
          </UndoProvider>
        </GlobalNoticeHost>
      </MantineProvider>
    </StrictMode>
  )
}

window.api.settings.onColorScheme(render)
void window.api.settings.colorScheme().then(render)
