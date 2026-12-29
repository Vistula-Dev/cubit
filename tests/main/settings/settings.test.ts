import { replyError } from '../../../src/shared/actionReply.ts'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { SettingsStore } from '../../../src/main/settings/SettingsStore.ts'
import { openSettings } from '../../support/settings.ts'
import { ProviderStore } from '../../../src/main/providers/ProviderStore.ts'
import {
  defaultSettings,
  settingsPatchSchema,
  settingsRequestSchema,
  settingsSchema
} from '../../../src/shared/settings.ts'
import { defaultProviderConfig } from '../../../src/shared/providers.ts'
import { waitFor } from '../../support/waitFor.ts'

test('Run capacity validates, persists through patch and JSON edits, and defaults for older files', async () => {
  const key = 'agents.maxConcurrentRuns'
  assert.equal(settingsSchema.parse({})[key], 4)
  for (let value = 1; value <= 16; value++) {
    assert.equal(settingsSchema.safeParse({ [key]: value }).success, true)
    assert.equal(settingsPatchSchema.safeParse({ [key]: value }).success, true)
  }
  for (const value of [0, 17, 1.5, '4']) {
    assert.equal(settingsSchema.safeParse({ [key]: value }).success, false)
    assert.equal(settingsPatchSchema.safeParse({ [key]: value }).success, false)
  }
  const directory = await mkdtemp(join(tmpdir(), 'cubit-settings-'))
  try {
    const store = await openSettings(directory)
    await store.patch({ [key]: 16 })
    assert.equal((await openSettings(directory)).snapshot().settings[key], 16)
    await store.write(JSON.stringify({ [key]: 1 }), store.snapshot().text)
    assert.equal((await openSettings(directory)).snapshot().settings[key], 1)
    await store.write('{"search.fuzzy":false}', store.snapshot().text)
    assert.equal((await openSettings(directory)).snapshot().settings[key], 4)
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})

test('font preferences have independent defaults and persist selected families and manual fallbacks', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'cubit-settings-'))
  try {
    const store = await openSettings(directory)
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
    const restored = await openSettings(directory)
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
    const store = await openSettings(directory)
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
      store.patch({ providers: { claude: { ...defaultProviderConfig(), enabled: false } } })
    ])
    assert.equal(store.snapshot().settings['search.fuzzy'], false)
    assert.equal(store.snapshot().settings['workItem.richTextControls'], false)
    assert.equal(store.snapshot().settings['appearance.fontSize'], 18)
    assert.equal(store.snapshot().settings['terminal.fontSize'], 20)
    assert.equal(store.snapshot().settings.providers.claude.enabled, false)
    assert.equal(store.snapshot().settings.providers.codex.enabled, true)
    await assert.rejects(store.patch({ 'appearance.fontSize': 0 }))
    assert.equal(
      settingsRequestSchema.safeParse({ action: 'openFile', path: 'arbitrary' }).success,
      false
    )
    assert.equal(settingsSchema.safeParse({ credential: 'secret' }).success, false)
    assert.equal(settingsSchema.safeParse({ 'terminal.scrollback': 1.5 }).success, false)
    const estimateTarget = { providerId: 'opencode', modelId: 'estimate', effort: null } as const
    const planningTarget = { providerId: 'codex', modelId: 'planner', effort: 'high' } as const
    await store.patch({
      'planning.estimateTarget': estimateTarget,
      'planning.planningTarget': planningTarget,
      'implementation.target': planningTarget
    })
    assert.deepEqual(store.snapshot().settings['planning.estimateTarget'], estimateTarget)
    assert.deepEqual(store.snapshot().settings['planning.planningTarget'], planningTarget)
    assert.deepEqual(store.snapshot().settings['implementation.target'], planningTarget)
    const restored = await openSettings(directory)
    assert.deepEqual(restored.snapshot().settings, store.snapshot().settings)
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})

test('JSON edits reject conflicts and invalid values without changing the file; omitted keys reset to defaults', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'cubit-settings-'))
  try {
    const store = await openSettings(directory)
    const original = store.snapshot().text
    await store.patch({ 'appearance.fontSize': 19 })
    const current = store.snapshot().text
    await assert.rejects(store.write('{}', original), /changed while/)
    await assert.rejects(store.write('{', current), /Invalid settings JSON/)
    await assert.rejects(store.write('{"terminal.fontSize":0}', current))
    assert.equal(await readFile(store.path, 'utf8'), current)
    store.connect({
      beforeChange: () => writeFile(store.path, '{"appearance.fontSize":22}')
    })
    await assert.rejects(store.write('{}', current), /changed while/)
    assert.equal(JSON.parse(await readFile(store.path, 'utf8'))['appearance.fontSize'], 22)
    store.connect({ beforeChange: async () => {} })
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
  const store = await openSettings(directory)
  try {
    let notifications = 0
    store.subscribe(() => notifications++)
    store.watch()
    await writeFile(store.path, '{"appearance.fontSize":21}')
    await waitFor(() => store.snapshot().settings['appearance.fontSize'] === 21)
    await writeFile(store.path, '{')
    await waitFor(() => !store.snapshot().ok)
    assert.equal(store.snapshot().settings['appearance.fontSize'], 21)
    assert.equal(await readFile(store.path, 'utf8'), '{')
    await writeFile(store.path, '{}')
    await waitFor(() => store.snapshot().ok)
    assert.equal(store.snapshot().settings['appearance.fontSize'], 16)
    assert.ok(notifications >= 3)
  } finally {
    store.close()
    await rm(directory, { recursive: true, force: true })
  }
})

test('provider choices stay in settings and the encrypted credential stays out of them', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'cubit-settings-'))
  try {
    const storage = {
      isEncryptionAvailable: () => true,
      encryptString: (value: string) => Buffer.from(`encrypted:${value}`),
      decryptString: (value: Buffer) => value.toString().slice(10)
    }
    const settings = await openSettings(directory)
    const providers = new ProviderStore(directory, storage, settings)
    await providers.load()
    await providers.setCredential('test-secret')
    assert.equal(providers.credential(), 'test-secret')
    assert.deepEqual(
      Object.keys(JSON.parse(await readFile(join(directory, 'providers.json'), 'utf8'))),
      ['credential']
    )
    assert.equal(settings.snapshot().text.includes('test-secret'), false)
    await providers.configure('claude', { ...providers.config('claude'), enabled: false })
    assert.equal(settings.snapshot().settings.providers.claude.enabled, false)
    const restored = await openSettings(directory)
    assert.equal(restored.snapshot().settings.providers.claude.enabled, false)
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})

test('rejected runtime changes preserve accepted settings and malformed startup files remain recoverable', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'cubit-settings-'))
  try {
    const store = await openSettings(directory)
    store.connect({
      beforeChange: async () => {
        throw new Error('Provider is busy.')
      }
    })
    const original = store.snapshot().text
    await assert.rejects(
      store.patch({ providers: { codex: { ...defaultProviderConfig(), enabled: false } } }),
      /busy/
    )
    assert.equal(await readFile(store.path, 'utf8'), original)
    await writeFile(store.path, '{broken')
    const restarted = await openSettings(directory)
    assert.match(replyError(restarted.snapshot()) ?? '', /Invalid settings JSON/)
    assert.equal(await readFile(store.path, 'utf8'), '{broken')
    await restarted.write('{}', '{broken')
    assert.equal(restarted.snapshot().ok, true)
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})

test('repository location preference defaults, persists, validates, and resets', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'cubit-settings-'))
  try {
    const store = await openSettings(directory)
    const key = 'projects.defaultRepositoryLocation'
    assert.equal(store.snapshot().settings[key], '~/CubitProjects')
    await store.patch({ [key]: join(directory, 'custom repositories') })
    const restored = await openSettings(directory)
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

test('settings refuse changes until the services that must accept them are connected', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'cubit-settings-'))
  try {
    const store = new SettingsStore(directory)
    await store.load()
    await assert.rejects(store.patch({ 'search.fuzzy': false }), /until Cubit has started/)
    assert.equal(store.snapshot().settings['search.fuzzy'], true)
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})

test('unknown settings at both levels are ignored, kept through patches, and listed', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'cubit-settings-'))
  try {
    const codex = { ...defaultProviderConfig(), model: 'chosen', transport: { kind: 'socket' } }
    const gemini = { enabled: true }
    const file = {
      'appearance.fontSize': 20,
      'removed.setting': ['kept'],
      providers: { codex, gemini }
    }
    await writeFile(join(directory, 'settings.json'), JSON.stringify(file))
    const store = await openSettings(directory)
    const names = ['providers.codex.transport', 'providers.gemini', 'removed.setting']
    assert.equal(store.snapshot().ok, true)
    assert.equal(store.snapshot().settings['appearance.fontSize'], 20)
    assert.equal(store.snapshot().settings.providers.codex.model, 'chosen')
    assert.deepEqual(store.snapshot().unknownKeys, names)
    assert.equal(settingsSchema.safeParse(store.snapshot().settings).success, true)

    await store.patch({ 'search.fuzzy': false })
    await store.patch({ providers: { codex: { ...defaultProviderConfig(), model: 'other' } } })
    assert.deepEqual(JSON.parse(await readFile(store.path, 'utf8')), {
      ...file,
      'search.fuzzy': false,
      providers: { codex: { ...codex, model: 'other' }, gemini }
    })
    assert.deepEqual(store.snapshot().unknownKeys, names)

    await store.write('{}', store.snapshot().text)
    assert.deepEqual(store.snapshot().unknownKeys, [])
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})

test('unknown settings added by another editor reach subscribers and do not excuse invalid values', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'cubit-settings-'))
  try {
    const store = await openSettings(directory)
    let listed: string[] = []
    store.subscribe((reply) => (listed = reply.unknownKeys))
    await writeFile(store.path, '{"appearance.fontSize":20,"removed.setting":1}')
    await store.refresh()
    assert.deepEqual(listed, ['removed.setting'])

    const invalid = '{"appearance.fontSize":99,"other.setting":1}'
    await writeFile(store.path, invalid)
    await store.refresh()
    const error = replyError(store.snapshot()) ?? ''
    assert.match(error, /^appearance\.fontSize: /)
    assert.doesNotMatch(error, /other\.setting/)
    assert.equal(store.snapshot().settings['appearance.fontSize'], 20)
    assert.deepEqual(listed, ['other.setting'])
    await assert.rejects(store.patch({ 'search.fuzzy': false }), /appearance\.fontSize/)
    assert.equal(await readFile(store.path, 'utf8'), invalid)
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})

test('a window can save only known settings', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'cubit-settings-'))
  try {
    const store = await openSettings(directory)
    const original = store.snapshot().text
    for (const patch of [
      { 'removed.setting': 1 },
      { providers: { gemini: defaultProviderConfig() } },
      { providers: { codex: { ...defaultProviderConfig(), transport: 'socket' } } }
    ]) {
      assert.equal(settingsRequestSchema.safeParse({ action: 'patch', patch }).success, false)
      await assert.rejects(store.patch(patch))
    }
    assert.equal(await readFile(store.path, 'utf8'), original)
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})
