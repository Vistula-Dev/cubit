import { strict as assert } from 'node:assert'
import test from 'node:test'
import {
  eagerReactDomServerModules,
  type RendererChunk
} from '../../scripts/perf/rendererEntryModules.ts'

function chunk(
  fileName: string,
  {
    isEntry = false,
    imports = [],
    modules = []
  }: {
    isEntry?: boolean
    imports?: string[]
    modules?: string[]
  } = {}
): RendererChunk {
  return { fileName, isEntry, imports, modules: Object.fromEntries(modules.map((id) => [id, {}])) }
}

test('rejects React DOM server in an entry or any statically imported chunk', () => {
  const entryServer = '/repo/node_modules/react-dom/server.browser.js'
  const sharedServer =
    'C:\\repo\\node_modules\\react-dom\\cjs\\react-dom-server.browser.production.js'
  const chunks = [
    chunk('entry.js', { isEntry: true, imports: ['shared.js'], modules: [entryServer] }),
    chunk('shared.js', { imports: ['entry.js', 'react-dom/server'], modules: [sharedServer] })
  ]
  assert.deepEqual(
    eagerReactDomServerModules(chunks),
    [entryServer, sharedServer, 'react-dom/server'].sort()
  )
})

test('allows server rendering in a lazy chunk while traversing static entry imports', () => {
  const chunks = [
    chunk('entry.js', { isEntry: true, imports: ['shared.js'] }),
    chunk('shared.js', { modules: ['/repo/node_modules/react-dom/client.js'] }),
    chunk('lazy-markdown.js', {
      modules: ['/repo/node_modules/react-dom/cjs/react-dom-server.browser.production.js']
    })
  ]
  assert.deepEqual(eagerReactDomServerModules(chunks), [])
})
