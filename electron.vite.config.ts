import { resolve } from 'node:path'
import { defineConfig } from 'electron-vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import ts from 'typescript'

export default defineConfig({
  main: {
    build: {
      rollupOptions: {
        input: {
          index: resolve('src/main/index.ts'),
          'persistence-worker': resolve('src/main/persistence/persistenceWorker.ts')
        }
      }
    },
    plugins: [
      {
        // The main process is not minified, so that stack traces stay readable.
        name: 'main-without-comments',
        apply: 'build',
        renderChunk: (code) => ({
          code: ts.transpileModule(code, {
            fileName: 'chunk.js',
            compilerOptions: {
              allowJs: true,
              removeComments: true,
              module: ts.ModuleKind.ESNext,
              target: ts.ScriptTarget.ESNext
            }
          }).outputText,
          map: null
        })
      }
    ]
  },
  preload: {
    build: { externalizeDeps: false }
  },
  renderer: {
    // The regular production build of React never reports commit durations to <Profiler>.
    resolve: { alias: { 'react-dom/client': 'react-dom/profiling' } },
    build: {
      minify: 'esbuild',
      // The content security policy blocks fonts inlined as data URLs.
      assetsInlineLimit: (file) => (file.endsWith('.woff2') ? false : undefined),
      rollupOptions: {
        output: {
          manualChunks(id) {
            if (/[/\\]node_modules[/\\]@(?:mantine|phosphor-icons)[/\\]/.test(id))
              return 'shared-ui'
            if (/[/\\]node_modules[/\\]@tiptap[/\\]/.test(id)) return 'shared-editor'
            return undefined
          }
        }
      }
    },
    plugins: [react({ babel: { plugins: ['babel-plugin-react-compiler'] } }), tailwindcss()]
  }
})
