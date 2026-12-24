import { readFileSync } from 'node:fs'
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
  preload: {
    build: { externalizeDeps: false },
    plugins: [
      {
        name: 'preload-size-budget',
        generateBundle(_, bundle) {
          const { bundles } = JSON.parse(readFileSync(resolve('perf-budgets.json'), 'utf8')) as {
            bundles: { preloadJs: { maxBytes: number } }
          }
          const preloadBytes = bundles.preloadJs.maxBytes
          const bytes = Object.values(bundle).reduce(
            (total, output) =>
              total + (output.type === 'chunk' ? Buffer.byteLength(output.code) : 0),
            0
          )
          if (bytes > preloadBytes)
            this.error(`Preload is ${bytes} bytes, exceeding its ${preloadBytes} byte budget.`)
        }
      }
    ]
  },
  renderer: {
    plugins: [react({ babel: { plugins: ['babel-plugin-react-compiler'] } }), tailwindcss()]
  }
})
