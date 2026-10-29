import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { copyFile, mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import {
  appStateDocumentSchema,
  PERSISTENCE_SCHEMA_VERSION
} from '../src/main/persistence/schemas.ts'
import { settingsSchema } from '../src/shared/settings.ts'

const root = join(process.env.APPDATA, 'cubit')
const statePath = join(root, 'persistence', 'app-state.json')
const settingsPath = join(root, 'settings.json')
const original = await readFile(statePath, 'utf8')
const settingsText = await readFile(settingsPath, 'utf8')
const state = JSON.parse(original)
const candidate = structuredClone(state)
const removed = []
for (const item of candidate.workItems) {
  const record = { workItemId: item.id, externalTask: {} }
  for (const key of ['confirmedDescription', 'pendingScope']) {
    if (item.externalTask && Object.hasOwn(item.externalTask, key)) {
      record.externalTask[key] = item.externalTask[key]
      delete item.externalTask[key]
    }
  }
  if (Object.hasOwn(item, 'clickUpPublication')) {
    record.clickUpPublication = item.clickUpPublication
    delete item.clickUpPublication
  }
  if (Object.keys(record.externalTask).length || Object.hasOwn(record, 'clickUpPublication')) {
    removed.push(record)
  }
}
assert.deepEqual(candidate.schemaVersion, PERSISTENCE_SCHEMA_VERSION)
appStateDocumentSchema.parse(candidate)
settingsSchema.parse(JSON.parse(settingsText))
const restored = structuredClone(candidate)
for (const record of removed) {
  const item = restored.workItems.find((item) => item.id === record.workItemId)
  Object.assign(item.externalTask, record.externalTask)
  if (Object.hasOwn(record, 'clickUpPublication'))
    item.clickUpPublication = record.clickUpPublication
}
assert.deepEqual(restored, state, 'Only the archived fields may change')
const text = `${JSON.stringify(candidate, null, 2)}\n`
console.log(
  JSON.stringify({
    mode: process.argv.includes('--apply') ? 'apply' : 'dry-run',
    source: statePath,
    originalSha256: createHash('sha256').update(original).digest('hex'),
    counts: Object.fromEntries(
      ['projects', 'workItems', 'conversations', 'ideas'].map((key) => [key, candidate[key].length])
    ),
    affectedWorkItems: removed.length,
    settingsValid: true,
    candidateValid: true,
    allOtherDataIdentical: true
  })
)
if (process.argv.includes('--apply')) {
  const backup = join(
    root,
    `manual-port-backup-${new Date().toISOString().replaceAll(/[:.]/g, '-')}`
  )
  await mkdir(backup)
  await copyFile(statePath, join(backup, 'app-state.json'))
  await copyFile(settingsPath, join(backup, 'settings.json'))
  await writeFile(
    join(backup, 'obsolete-clickup-metadata.json'),
    `${JSON.stringify(removed, null, 2)}\n`,
    { flag: 'wx' }
  )
  assert.equal(await readFile(join(backup, 'app-state.json'), 'utf8'), original)
  assert.equal(
    await readFile(statePath, 'utf8'),
    original,
    'Save changed since it was read; aborting'
  )
  const temporary = `${statePath}.manual-port.tmp`
  await writeFile(temporary, text, { flag: 'wx' })
  assert.equal(
    await readFile(statePath, 'utf8'),
    original,
    'Save changed before replacement; aborting'
  )
  await rename(temporary, statePath)
  const persisted = JSON.parse(await readFile(statePath, 'utf8'))
  appStateDocumentSchema.parse(persisted)
  assert.deepEqual(persisted, candidate)
  assert.equal(await readFile(settingsPath, 'utf8'), settingsText)
  console.log(JSON.stringify({ result: 'validated', backup }))
}
