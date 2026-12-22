import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import type { TrustedIpc } from '../../../src/main/TrustedIpc'
import { PERSISTENCE_SCHEMA_VERSION } from '../../../src/main/persistence/schemas'
import { writeFileAtomically } from '../../../src/main/persistence/writeFileAtomically'
import { WorkbenchWindows } from '../../../src/main/windows/WorkbenchWindows'

jest.mock('electron', () => ({ screen: { getAllDisplays: () => [] } }))

test('quitting before the floating windows were restored keeps their saved list', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'cubit-windows-'))
  try {
    const path = join(directory, 'workspace-windows.json')
    const saved = JSON.stringify({
      schemaVersion: PERSISTENCE_SCHEMA_VERSION,
      windows: [{ id: randomUUID() }]
    })
    await writeFileAtomically(path, saved)
    const windows = new WorkbenchWindows(directory, {} as TrustedIpc, () => {
      throw new Error('No window should open.')
    })
    await windows.preserveForQuit()
    expect(await readFile(path, 'utf8')).toBe(saved)
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})
