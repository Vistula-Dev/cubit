import './assets/main.css'

import { colorsTuple, createTheme, MantineProvider } from '@mantine/core'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import { SettingsProvider } from './components/SettingsProvider'

const theme = createTheme({
  black: 'var(--color-background)',
  white: 'var(--color-foreground)',
  colors: { dark: colorsTuple('var(--color-background-secondary)') },
  fontFamily: 'var(--font-sans)',
  fontFamilyMonospace: 'var(--font-mono)',
  primaryColor: 'dark'
})

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <MantineProvider forceColorScheme="dark" theme={theme}>
      <SettingsProvider>
        <App />
      </SettingsProvider>
    </MantineProvider>
  </StrictMode>
)
