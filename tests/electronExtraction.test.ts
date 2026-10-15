import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { crc32, deflateRawSync } from 'node:zlib'

type ExtractZip = (archive: string, options: { dir: string }) => Promise<void>

// Resolve the same extractor Electron's installer uses, including pnpm overrides.
const require = createRequire(import.meta.url)
const electronRequire = createRequire(require.resolve('electron'))
const extract: ExtractZip = electronRequire('extract-zip')

function createArchive(name: string, contents: Buffer): Buffer {
  const filename = Buffer.from(name)
  const compressed = deflateRawSync(contents)
  const checksum = crc32(contents)
  const local = Buffer.alloc(30)
  local.writeUInt32LE(0x04034b50, 0)
  local.writeUInt16LE(20, 4)
  local.writeUInt16LE(8, 8)
  local.writeUInt32LE(checksum, 14)
  local.writeUInt32LE(compressed.length, 18)
  local.writeUInt32LE(contents.length, 22)
  local.writeUInt16LE(filename.length, 26)

  const central = Buffer.alloc(46)
  central.writeUInt32LE(0x02014b50, 0)
  central.writeUInt16LE(20, 4)
  central.writeUInt16LE(20, 6)
  central.writeUInt16LE(8, 10)
  central.writeUInt32LE(checksum, 16)
  central.writeUInt32LE(compressed.length, 20)
  central.writeUInt32LE(contents.length, 24)
  central.writeUInt16LE(filename.length, 28)

  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0)
  end.writeUInt16LE(1, 8)
  end.writeUInt16LE(1, 10)
  end.writeUInt32LE(central.length + filename.length, 12)
  end.writeUInt32LE(local.length + filename.length + compressed.length, 16)
  return Buffer.concat([local, filename, compressed, central, filename, end])
}

test(
  'Electron installer fully extracts files larger than the stream buffer',
  { timeout: 5000 },
  async () => {
    const directory = await mkdtemp(join(tmpdir(), 'ai-agile-electron-extraction-'))
    const contents = randomBytes(256 * 1024)
    const archive = join(directory, 'electron.zip')
    const destination = join(directory, 'dist')

    try {
      await writeFile(archive, createArchive('electron', contents))
      await extract(archive, { dir: destination })
      assert.deepEqual(await readFile(join(destination, 'electron')), contents)
    } finally {
      await rm(directory, { recursive: true, force: true })
    }
  }
)
