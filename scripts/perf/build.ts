import { mkdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import { build } from 'electron-vite'
import type { Plugin } from 'vite'
import { eagerModules, eagerReactDomServerModules, staticImports } from './rendererEntryModules.ts'

const metrics = 'output/bundle-metrics.json'
const sizes: Record<string, number> = { totalJs: 0 }
const violations: string[] = []
const chunks: Record<string, number> = {}

// Measure the files Electron will load, after all output transforms. Keep metadata out of the app.
const measure: Plugin = {
  name: 'cubit-bundle-metrics',
  writeBundle(options, bundle) {
    const dir = options.dir!
    const target = basename(dir)
    const scripts = Object.values(bundle).filter((file) => file.type === 'chunk')
    const bytes = (file: string): number => statSync(join(dir, file)).size
    const sum = (files: Iterable<string>): number =>
      [...files].reduce((total, file) => total + bytes(file), 0)
    const all = sum(scripts.map((script) => script.fileName))
    sizes.totalJs += all
    for (const script of scripts) chunks[target + '/' + script.fileName] = bytes(script.fileName)
    const entries = scripts.filter((script) => script.isEntry)
    if (!entries.length) throw new Error('Missing entry for ' + target)
    if (target === 'preload') sizes.preloadJs = all
    if (target === 'main') {
      const main = entries.find((chunk) => chunk.fileName === 'index.js')
      if (!main) throw new Error('Missing main entry')
      const startup = staticImports(scripts, [main])
      sizes.mainStartupJs = sum(
        scripts.filter((chunk) => startup.has(chunk.fileName)).map((chunk) => chunk.fileName)
      )
      sizes.persistenceWorkerJs = bytes('persistence-worker.js')
      violations.push(...eagerModules(scripts, /[/\\]repository[/\\]WorkspaceToolsService\.ts$/))
    }
    if (target === 'renderer') {
      const startup = staticImports(scripts)
      const eager = scripts.filter((chunk) => startup.has(chunk.fileName))
      sizes.rendererEntryJs = sum(entries.map((chunk) => chunk.fileName))
      sizes.rendererStartupJs = sum(eager.map((chunk) => chunk.fileName))
      sizes.rendererLazyJs = all - sizes.rendererStartupJs
      const css = new Set(eager.flatMap((chunk) => [...chunk.viteMetadata!.importedCss]))
      if (!css.size) throw new Error('Missing startup CSS')
      sizes.rendererEntryCss = sum(css)
      violations.push(
        ...eagerReactDomServerModules(scripts),
        ...eagerModules(
          scripts,
          /[/\\]views[/\\](?:ConversationView|IdeasView|KanbanView|ProjectEditorView|WorkItemView|IdeaView)\.tsx$/
        )
      )
    }
  }
}

mkdirSync('output', { recursive: true })
rmSync(metrics, { force: true })
await build({ plugins: [measure] })
writeFileSync(metrics, JSON.stringify({ sizes, violations, chunks }, null, 2) + '\n')
