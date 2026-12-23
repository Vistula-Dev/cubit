import { strict as assert } from 'node:assert'
import test from 'node:test'
import { installMethod, isNewerRelease } from '../../../src/main/providers/ProviderUpdates.ts'

test('offers only higher plain releases', () => {
  assert.equal(isNewerRelease('0.171.0', '0.172.0'), true)
  assert.equal(isNewerRelease('2.1.330', '2.1.331'), true)
  assert.equal(isNewerRelease('2.1.9', '2.1.10'), true)
  assert.equal(isNewerRelease('2.1.331', '2.1.331'), false)
  assert.equal(isNewerRelease('2.2.0', '2.1.999'), false)
  assert.equal(isNewerRelease('2.1.330', '2.1.331-beta.1'), false)
  assert.equal(isNewerRelease('unknown', '1.0.0'), false)
})

test('detects how a CLI was installed from its resolved path', () => {
  assert.deepEqual(installMethod('claude', 'C:\\Users\\Me\\.local\\bin\\claude.exe', 'win32'), {
    kind: 'claude-native'
  })
  assert.deepEqual(
    installMethod('claude', '/home/me/.local/share/claude/versions/2.1.330', 'linux'),
    { kind: 'claude-native' }
  )
  assert.deepEqual(
    installMethod(
      'codex',
      'C:\\Users\\Me\\AppData\\Roaming\\npm\\node_modules\\@openai\\codex\\node_modules\\@openai\\codex-win32-x64\\vendor\\x86_64-pc-windows-msvc\\codex\\codex.exe',
      'win32'
    ),
    { kind: 'npm', prefix: 'C:/Users/Me/AppData/Roaming/npm' }
  )
  assert.deepEqual(
    installMethod('codex', '/usr/local/lib/node_modules/@openai/codex/vendor/codex', 'darwin'),
    { kind: 'npm', prefix: '/usr/local' }
  )
  assert.deepEqual(
    installMethod(
      'codex',
      '/home/me/.local/share/pnpm/global/5/.pnpm/@openai+codex@0.1.0/node_modules/@openai/codex/bin/codex',
      'linux'
    ),
    { kind: 'pnpm' }
  )
  assert.deepEqual(
    installMethod(
      'codex',
      '/home/me/.bun/install/global/node_modules/@openai/codex/bin/codex',
      'linux'
    ),
    { kind: 'bun' }
  )
})

test('offers no update for installs it cannot reproduce safely', () => {
  // Homebrew, a project-local package, and a prefix cmd.exe would expand.
  assert.equal(installMethod('codex', '/opt/homebrew/Caskroom/codex/0.1.0/codex', 'darwin'), null)
  assert.equal(installMethod('codex', '/repo/node_modules/@openai/codex/bin/codex', 'linux'), null)
  assert.equal(
    installMethod('codex', 'C:\\100%\\npm\\node_modules\\@openai\\codex\\codex.exe', 'win32'),
    null
  )
  assert.equal(installMethod('claude', 'C:\\Tools\\claude.exe', 'win32'), null)
})
