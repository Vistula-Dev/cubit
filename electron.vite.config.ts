import { resolve } from 'path'
import { defineConfig } from 'electron-vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

const githubClientId = 'Iv23liQ4yl8cicb7DOnK'

export default defineConfig({
  main: {
    define: {
      'process.env.CUBIT_GITHUB_CLIENT_ID': JSON.stringify(githubClientId)
    }
  },
  preload: { build: { externalizeDeps: false } },
  renderer: {
    resolve: {
      alias: {
        '@renderer': resolve('src/renderer/src')
      }
    },
    plugins: [react(), tailwindcss()]
  }
})
