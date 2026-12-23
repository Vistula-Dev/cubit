import assert from 'node:assert/strict'
import { mkdtemp, realpath, rm, symlink } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { discoverShells } from '../../../src/main/terminal/shells.ts'

test(
  'Linux shell discovery deduplicates executable aliases with the same invocation name',
  { skip: process.platform !== 'linux' },
  async () => {
    const directory = await mkdtemp(join(tmpdir(), 'cubit-shells-'))
    const originalShell = process.env.SHELL
    try {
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
      if (originalShell === undefined) delete process.env.SHELL
      else process.env.SHELL = originalShell
      await rm(directory, { recursive: true, force: true })
    }
  }
)
