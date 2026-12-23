import { resolve } from 'node:path'
import { defineConfig } from 'electron-vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

export default defineConfig({
  main: {
    build: {
      rollupOptions: {
        input: {
          index: resolve('src/main/index.ts'),
          'persistence-worker': resolve('src/main/persistence/persistenceWorker.ts')
        }
      }
    }
  },
  preload: { build: { externalizeDeps: false } },
  renderer: {
    plugins: [react({ babel: { plugins: ['babel-plugin-react-compiler'] } }), tailwindcss()]
  }
})
