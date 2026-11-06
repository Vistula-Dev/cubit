import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import { SettingsStore } from '../src/main/settings/SettingsStore.ts'
import { ProviderStore } from '../src/main/providers/ProviderStore.ts'
import { defaultSettings, settingsRequestSchema, settingsSchema } from '../src/shared/settings.ts'
import { defaultProviderConfig } from '../src/shared/providers.ts'

test('font preferences have independent defaults and persist selected families and manual fallbacks', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'cubit-settings-'))
  try {
    const store = new SettingsStore(directory)
    await store.load()
    assert.equal(store.snapshot().settings['appearance.fontFamily'], "'JetBrains Mono', monospace")
    assert.equal(store.snapshot().settings['appearance.chatFontFamily'], 'Inter, sans-serif')
    assert.equal(
      store.snapshot().settings['appearance.codeFontFamily'],
      "'JetBrains Mono', monospace"
    )
    assert.equal(store.snapshot().settings['terminal.fontFamily'], 'monospace')
    const fonts = {
      'appearance.fontFamily': 'Joan',
      'appearance.chatFontFamily': 'Atkinson Hyperlegible',
      'appearance.codeFontFamily': "'My Custom Font', monospace",
      'terminal.fontFamily': 'Consolas'
    }
    await store.patch(fonts)
    for (const value of ['', ' ', 'x'.repeat(201)]) {
      await assert.rejects(store.patch({ 'appearance.chatFontFamily': value }))
      await assert.rejects(store.patch({ 'appearance.codeFontFamily': value }))
    }
    const restored = new SettingsStore(directory)
    await restored.load()
    for (const key of Object.keys(fonts) as (keyof typeof fonts)[]) {
      assert.equal(restored.snapshot().settings[key], fonts[key])
    }
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})

test('settings validate known keys, use defaults, and patch without resetting other preferences', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'cubit-settings-'))
  try {
    const store = new SettingsStore(directory)
    await store.load()
    assert.deepEqual(store.snapshot().settings, defaultSettings)
    assert.equal(store.snapshot().settings['workItem.richTextControls'], true)
    assert.equal(store.snapshot().settings['search.fuzzy'], true)
    assert.equal(store.snapshot().settings['github.pullRequestTarget'], 'project-default')
    await store.patch({ 'github.pullRequestTarget': 'work-item-source' })
    assert.equal(store.snapshot().settings['github.pullRequestTarget'], 'work-item-source')
    await assert.rejects(store.patch({ 'github.pullRequestTarget': 'invalid' }))
    await store.patch({ 'workItem.richTextControls': false, 'search.fuzzy': false })
    await assert.rejects(store.patch({ 'search.fuzzy': 'yes' }))
    await Promise.all([
      store.patch({ 'appearance.fontSize': 18 }),
      store.patch({ 'terminal.fontSize': 20 }),
      store.patch({ providers: { ollama: { ...defaultProviderConfig('ollama'), port: 11435 } } })
    ])
    assert.equal(store.snapshot().settings['search.fuzzy'], false)
    assert.equal(store.snapshot().settings['workItem.richTextControls'], false)
    assert.equal(store.snapshot().settings['appearance.fontSize'], 18)
    assert.equal(store.snapshot().settings['terminal.fontSize'], 20)
    assert.equal(store.snapshot().settings.providers.ollama.port, 11435)
    assert.equal(store.snapshot().settings.providers.codex.port, 11434)
    await assert.rejects(store.patch({ 'appearance.fontSize': 0 }))
    assert.equal(
      settingsRequestSchema.safeParse({ action: 'openFile', path: 'arbitrary' }).success,
      false
    )
    assert.equal(settingsSchema.safeParse({ credential: 'secret' }).success, false)
    assert.equal(settingsSchema.safeParse({ 'terminal.scrollback': 1.5 }).success, false)
    const estimateTarget = { providerId: 'ollama', modelId: 'estimate', effort: null } as const
    const planningTarget = { providerId: 'codex', modelId: 'planner', effort: 'high' } as const
    await store.patch({
      'planning.estimateTarget': estimateTarget,
      'planning.planningTarget': planningTarget,
      'implementation.target': planningTarget
    })
    assert.deepEqual(store.snapshot().settings['planning.estimateTarget'], estimateTarget)
    assert.deepEqual(store.snapshot().settings['planning.planningTarget'], planningTarget)
    assert.deepEqual(store.snapshot().settings['implementation.target'], planningTarget)
    const restored = new SettingsStore(directory)
    await restored.load()
    assert.deepEqual(restored.snapshot().settings, store.snapshot().settings)
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})

test('JSON edits reject conflicts and invalid values without changing the file; omitted keys reset to defaults', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'cubit-settings-'))
  try {
    const store = new SettingsStore(directory)
    await store.load()
    const original = store.snapshot().text
    await store.patch({ 'appearance.fontSize': 19 })
    const current = store.snapshot().text
    await assert.rejects(store.write('{}', original), /changed while/)
    await assert.rejects(store.write('{', current), SyntaxError)
    await assert.rejects(store.write('{"terminal.fontSize":0}', current))
    assert.equal(await readFile(store.path, 'utf8'), current)
    store.beforeChange = async () => {
      await writeFile(store.path, '{"appearance.fontSize":22}')
    }
    await assert.rejects(store.write('{}', current), /changed while/)
    assert.equal(JSON.parse(await readFile(store.path, 'utf8'))['appearance.fontSize'], 22)
    store.beforeChange = async () => {}
    await store.refresh()
    const latest = store.snapshot().text
    await store.write('{}', latest)
    assert.deepEqual(store.snapshot().settings, defaultSettings)
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})

test('external edits notify subscribers, keep last valid settings on errors, and recover after repair', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'cubit-settings-'))
  const store = new SettingsStore(directory)
  try {
    await store.load()
    let notifications = 0
    store.subscribe(() => notifications++)
    store.watch()
    const waitFor = async (condition: () => boolean): Promise<void> => {
      for (let attempt = 0; attempt < 50 && !condition(); attempt++) await delay(50)
      assert.ok(condition(), 'file watcher delivered the expected state')
    }
    await writeFile(store.path, '{"appearance.fontSize":21}')
    await waitFor(() => store.snapshot().settings['appearance.fontSize'] === 21)
    await writeFile(store.path, '{')
    await waitFor(() => store.snapshot().error !== null)
    assert.equal(store.snapshot().settings['appearance.fontSize'], 21)
    assert.equal(await readFile(store.path, 'utf8'), '{')
    await writeFile(store.path, '{}')
    await waitFor(() => store.snapshot().error === null)
    assert.equal(store.snapshot().settings['appearance.fontSize'], 16)
    assert.ok(notifications >= 3)
  } finally {
    store.close()
    await rm(directory, { recursive: true, force: true })
  }
})

test('migration keeps provider choices and encrypted credentials separate, with no duplicate provider settings', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'cubit-settings-'))
  try {
    const storage = {
      isEncryptionAvailable: () => true,
      encryptString: (value: string) => Buffer.from(`encrypted:${value}`),
      decryptString: (value: Buffer) => value.toString().slice(10)
    }
    const old = new ProviderStore(directory, storage)
    await old.load()
    await old.configure('ollama', { ...defaultProviderConfig('ollama'), port: 11436 })
    await old.setCredential('test-secret')
    const settings = new SettingsStore(directory)
    await settings.load()
    const providers = new ProviderStore(directory, storage, settings)
    await providers.load()
    assert.equal(providers.config('ollama').port, 11436)
    assert.equal(providers.credential(), 'test-secret')
    assert.deepEqual(
      Object.keys(JSON.parse(await readFile(join(directory, 'providers.json'), 'utf8'))),
      ['credential']
    )
    assert.equal(settings.snapshot().text.includes('test-secret'), false)
    await providers.configure('ollama', { ...providers.config('ollama'), port: 11437 })
    assert.equal(settings.snapshot().settings.providers.ollama.port, 11437)
    await settings.migrateSidebar(false, 60)
    await settings.migrateSidebar(true, 70)
    assert.equal(settings.snapshot().settings['sidebar.groupByProject'], false)
    assert.equal(settings.snapshot().settings['sidebar.split'], 60)
    const restored = new SettingsStore(directory)
    await restored.load()
    assert.equal(restored.snapshot().settings.providers.ollama.port, 11437)
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})

test('rejected runtime changes preserve accepted settings and malformed startup files remain recoverable', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'cubit-settings-'))
  try {
    const store = new SettingsStore(directory)
    await store.load()
    store.beforeChange = async () => {
      throw new Error('Provider is busy.')
    }
    const original = store.snapshot().text
    await assert.rejects(
      store.patch({ providers: { codex: { ...defaultProviderConfig('codex'), enabled: false } } }),
      /busy/
    )
    assert.equal(await readFile(store.path, 'utf8'), original)
    await writeFile(store.path, '{broken')
    const restarted = new SettingsStore(directory)
    await restarted.load()
    assert.match(restarted.snapshot().error!, /Invalid settings JSON/)
    assert.equal(await readFile(store.path, 'utf8'), '{broken')
    await restarted.write('{}', '{broken')
    assert.equal(restarted.snapshot().error, null)
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})

test('repository location preference defaults, persists, validates, and resets', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'cubit-settings-'))
  try {
    const store = new SettingsStore(directory)
    await store.load()
    const key = 'projects.defaultRepositoryLocation'
    assert.equal(store.snapshot().settings[key], '~/CubitProjects')
    await store.patch({ [key]: join(directory, 'custom repositories') })
    const restored = new SettingsStore(directory)
    await restored.load()
    assert.equal(restored.snapshot().settings[key], join(directory, 'custom repositories'))
    for (const value of ['', ' ', 'x'.repeat(4097)]) {
      await assert.rejects(restored.patch({ [key]: value }))
    }
    await restored.patch({ [key]: defaultSettings[key] })
    await store.refresh()
    assert.equal(store.snapshot().settings[key], '~/CubitProjects')
    assert.equal(settingsSchema.parse({})[key], '~/CubitProjects')
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})
