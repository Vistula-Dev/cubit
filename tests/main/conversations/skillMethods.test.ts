import { SkillCaptures } from '../../../src/main/persistence/SkillCaptures.ts'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, symlink, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { SkillMethods, skillIdentity } from '../../../src/main/conversations/skills/SkillMethods.ts'
import { presetSteps, skillPresetSchema } from '../../../src/shared/skillMethods.ts'

test('both presets cover the fixed stages and Superpowers is persisted', () => {
  const matt = presetSteps('Matt')
  const superpowers = presetSteps('Superpowers')
  assert.deepEqual(
    superpowers.map(({ slot }) => slot),
    matt.map(({ slot }) => slot)
  )
  assert.ok(superpowers.every(({ skill }) => skill.startsWith('superpowers:')))
  assert.equal(
    skillPresetSchema.parse({ name: 'Superpowers', version: 1, revision: 1, selections: {} }).name,
    'Superpowers'
  )
})

test('delegation requires runtime evidence, and example links are not dependencies', async () => {
  const root = await mkdtemp(join(tmpdir(), 'cubit-method-tools-'))
  try {
    const path = join(root, 'review', 'SKILL.md')
    await mkdir(join(root, 'review'))
    await writeFile(path, '# Review\n```md\n[example](missing.md)\n```')
    await writeFile(
      join(root, 'review', 'cubit-skill.json'),
      JSON.stringify({ slots: ['review'], tools: ['delegation'] })
    )
    const skill = {
      id: skillIdentity('repo', path),
      name: 'review',
      description: '',
      scope: 'repo',
      path
    }
    const methods = new SkillMethods(new SkillCaptures(root))
    assert.match((await methods.inspect(skill, [skill])).errors.join(), /delegation/)
    assert.deepEqual(await methods.inspect(skill, [skill], ['delegation']), {
      slots: ['review'],
      errors: []
    })
    const pinned = await methods.pin([skill], [skill], 'review', 1, ['delegation'])
    await assert.rejects(methods.validate(pinned, [skill]), /delegation/)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('a skill reached through a linked directory is captured from its real package', async () => {
  const root = await mkdtemp(join(tmpdir(), 'cubit-linked-skill-'))
  try {
    await mkdir(join(root, 'package'))
    await writeFile(join(root, 'package', 'SKILL.md'), '[Contract](contract.md)')
    await writeFile(join(root, 'package', 'contract.md'), '# Contract')
    await symlink(join(root, 'package'), join(root, 'linked'), 'junction')
    const path = join(root, 'linked', 'SKILL.md')
    const skill = {
      id: skillIdentity('user', path),
      name: 'review',
      description: '',
      scope: 'user',
      path
    }
    const methods = new SkillMethods(new SkillCaptures(root))
    const pinned = await methods.pin([skill], [skill], null, null)
    assert.deepEqual(
      (await methods.captures.read(pinned.selected[0].digest)).map((file) => file.path),
      [join(root, 'package', 'SKILL.md'), join(root, 'package', 'contract.md')]
    )
    await methods.validate(pinned, [skill])
    // Saving the same skill again repairs a damaged capture.
    const { digest } = pinned.selected[0]
    const files = await methods.captures.read(digest)
    await writeFile(join(root, 'persistence', 'skill-captures', `${digest}.json`), '[')
    await assert.rejects(methods.captures.read(digest))
    assert.equal(await methods.captures.save(files), digest)
    assert.deepEqual(await methods.captures.read(digest), files)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('Superpowers captures sibling support within its validated bounded package', async () => {
  const root = await mkdtemp(join(tmpdir(), 'cubit-superpowers-package-'))
  try {
    await mkdir(join(root, '.codex-plugin'))
    const manifest = join(root, '.codex-plugin/plugin.json')
    await writeFile(manifest, JSON.stringify({ name: 'superpowers', skills: './skills/' }))
    await mkdir(join(root, 'skills', 'requesting-code-review'), { recursive: true })
    await mkdir(join(root, 'skills', 'support'))
    const path = join(root, 'skills/requesting-code-review/SKILL.md')
    await writeFile(path, '[Reviewer](../support/reviewer.md)')
    await writeFile(join(root, 'skills/support/reviewer.md'), '# Review instructions')
    const skill = {
      id: skillIdentity('user', path),
      name: 'superpowers:requesting-code-review',
      scope: 'user',
      description: '',
      path
    }
    const methods = new SkillMethods(new SkillCaptures(root))
    const pinned = await methods.pin([skill], [skill], 'review', 1, ['delegation'])
    assert.equal((await methods.captures.read(pinned.selected[0].digest)).length, 3)
    await writeFile(
      manifest,
      JSON.stringify({ name: 'superpowers', skills: './skills/', version: 'changed' })
    )
    await assert.rejects(methods.validate(pinned, [skill], ['delegation']), /changed/)
    await writeFile(path, '[Escape](../../../outside.md)')
    assert.match((await methods.inspect(skill, [skill], ['delegation'])).errors.join(), /boundary/)
    await writeFile(path, '[Missing](missing.md)')
    assert.match(
      (await methods.inspect(skill, [skill], ['delegation'])).errors.join(),
      /missing file: missing\.md/
    )
    await writeFile(manifest, 'x'.repeat(16_385))
    assert.match((await methods.inspect(skill, [skill], ['delegation'])).errors.join(), /limit/)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('Superpowers brainstorming pins its required reviewer and visual instructions', async () => {
  const root = await mkdtemp(join(tmpdir(), 'cubit-brainstorming-support-'))
  try {
    const path = join(root, 'SKILL.md')
    await writeFile(path, '# Brainstorming')
    await writeFile(join(root, 'builder-check-prompt.md'), '# Builder review')
    await writeFile(join(root, 'visual-companion.md'), '# Visual discussion')
    const skill = {
      id: skillIdentity('user', path),
      name: 'superpowers:brainstorming',
      scope: 'user',
      description: '',
      path
    }
    const methods = new SkillMethods(new SkillCaptures(root))
    const pinned = await methods.pin([skill], [skill], 'discovery', 1, ['delegation'])
    assert.equal((await methods.captures.read(pinned.selected[0].digest)).length, 3)
    await writeFile(join(root, 'builder-check-prompt.md'), '# Changed instructions')
    await assert.rejects(methods.validate(pinned, [skill], ['delegation']), /changed/)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
