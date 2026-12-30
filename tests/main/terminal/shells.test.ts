import assert from 'node:assert/strict'
import { mkdtemp, realpath, rm, symlink } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import test from 'node:test'
import {
  clearShellCache,
  discoverShells,
  type ShellDiscoveryFs
} from '../../../src/main/terminal/shells.ts'

test(
  'Linux shell discovery deduplicates executable aliases with the same invocation name',
  { skip: process.platform !== 'linux' },
  async () => {
    const directory = await mkdtemp(join(tmpdir(), 'cubit-shells-'))
    const originalShell = process.env.SHELL
    try {
      clearShellCache()
      const alias = join(directory, 'sh')
      await symlink('/bin/sh', alias)
      process.env.SHELL = alias
      const profiles = await discoverShells()
      assert.equal(profiles[0].id, alias)
      const identities = await Promise.all(
        profiles.map(async ({ name, executable }) => `${name}:${await realpath(executable)}`)
      )
      assert.equal(new Set(identities).size, profiles.length)
      const target = await realpath('/bin/sh')
      assert.equal(identities.filter((identity) => identity === `sh:${target}`).length, 1)
    } finally {
      clearShellCache()
      if (originalShell === undefined) delete process.env.SHELL
      else process.env.SHELL = originalShell
      await rm(directory, { recursive: true, force: true })
    }
  }
)

test('discoverShells probes candidate paths concurrently, caches when PATH is unchanged, and invalidates on change or refresh', async () => {
  const originalPath = process.env.PATH
  const originalShell = process.env.SHELL
  const originalComSpec = process.env.ComSpec
  const originalProgramFiles = process.env.ProgramFiles
  const windows = process.platform === 'win32'
  let accessCalls = 0
  let readFileCalls = 0
  let realpathCalls = 0
  let activeProbes = 0
  let maxConcurrentProbes = 0

  const firstDir = windows ? 'C:\\fake-bin-1' : '/fake-bin-1'
  const secondDir = windows ? 'C:\\fake-bin-2' : '/fake-bin-2'
  const expectedPrimary = windows ? join(firstDir, 'cmd.exe') : '/fake-shell/zsh'
  const expectedSecondary = windows ? join(secondDir, 'pwsh.exe') : '/fake-shell/bash'
  const existing = new Set([expectedPrimary, expectedSecondary, '/bin/sh'])

  const fakeFs: ShellDiscoveryFs = {
    access: (async (filePath: Parameters<ShellDiscoveryFs['access']>[0]) => {
      accessCalls++
      activeProbes++
      maxConcurrentProbes = Math.max(maxConcurrentProbes, activeProbes)
      await new Promise((resolve) => setTimeout(resolve, 10))
      activeProbes--
      if (!existing.has(String(filePath))) {
        const error = new Error('ENOENT') as NodeJS.ErrnoException
        error.code = 'ENOENT'
        throw error
      }
    }) as ShellDiscoveryFs['access'],
    readFile: (async () => {
      readFileCalls++
      return `${expectedSecondary}\n/fake-shell/missing\n`
    }) as unknown as ShellDiscoveryFs['readFile'],
    realpath: (async (filePath: Parameters<ShellDiscoveryFs['realpath']>[0]) => {
      realpathCalls++
      return String(filePath)
    }) as unknown as ShellDiscoveryFs['realpath']
  }

  try {
    clearShellCache()
    process.env.PATH = [firstDir, secondDir].join(delimiter)
    if (windows) {
      process.env.ComSpec = expectedPrimary
      process.env.ProgramFiles = 'C:\\FakeProgramFiles'
    } else {
      process.env.SHELL = expectedPrimary
    }

    const first = await discoverShells({ fs: fakeFs })
    assert.ok(maxConcurrentProbes > 1, `Expected concurrent probes, got ${maxConcurrentProbes}`)
    assert.equal(first[0]?.executable, expectedPrimary)
    assert.ok(first.some((profile) => profile.executable === expectedSecondary))

    const accessAfterFirst = accessCalls
    const readFileAfterFirst = readFileCalls
    const realpathAfterFirst = realpathCalls

    const second = await discoverShells({ fs: fakeFs })
    assert.deepEqual(second, first)
    assert.equal(accessCalls, accessAfterFirst)
    assert.equal(readFileCalls, readFileAfterFirst)
    assert.equal(realpathCalls, realpathAfterFirst)

    // Mutating the returned array must not corrupt the cache.
    second.pop()
    const third = await discoverShells({ fs: fakeFs })
    assert.deepEqual(third, first)
    assert.equal(accessCalls, accessAfterFirst)

    // Explicit refresh invalidates the cache.
    const refreshed = await discoverShells({ refresh: true, fs: fakeFs })
    assert.deepEqual(refreshed, first)
    assert.ok(accessCalls > accessAfterFirst)

    // Changing PATH invalidates the cache automatically.
    const accessBeforePathChange = accessCalls
    process.env.PATH = [secondDir, firstDir].join(delimiter)
    await discoverShells({ fs: fakeFs })
    assert.ok(accessCalls > accessBeforePathChange)
  } finally {
    clearShellCache()
    if (originalPath === undefined) delete process.env.PATH
    else process.env.PATH = originalPath
    if (originalShell === undefined) delete process.env.SHELL
    else process.env.SHELL = originalShell
    if (originalComSpec === undefined) delete process.env.ComSpec
    else process.env.ComSpec = originalComSpec
    if (originalProgramFiles === undefined) delete process.env.ProgramFiles
    else process.env.ProgramFiles = originalProgramFiles
  }
})
