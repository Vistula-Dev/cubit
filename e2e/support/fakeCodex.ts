import { pathToFileURL } from 'node:url'
import { chmod, mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { ProviderConfig } from '../../src/shared/providers'

/** Installs the fake Codex and its skills, and selects it in the settings. */
export async function configureFakeCodex(userData: string): Promise<void> {
  for (const name of ['review', 'docs', 'ask-matt', 'blocked']) {
    const packagePath = join(userData, 'skills', name)
    await mkdir(packagePath, { recursive: true })
    await writeFile(join(packagePath, 'SKILL.md'), `# ${name}\nPropose reviewed content.`)
    await writeFile(
      join(packagePath, 'cubit-skill.json'),
      JSON.stringify({
        slots: name === 'ask-matt' ? [] : ['planning', 'specification', 'implementation', 'review'],
        ...(name === 'blocked' ? { tools: ['delegation'] } : {})
      })
    )
  }
  const script = join(userData, 'app-server')
  const server = pathToFileURL(join(process.cwd(), 'e2e', 'support', 'fakeCodexServer.ts'))
  await writeFile(script, `#!/usr/bin/env node\nimport(${JSON.stringify(server.href)})\n`)
  await chmod(script, 0o700)
  const executable = process.platform === 'win32' ? process.execPath : script
  const config: ProviderConfig = {
    enabled: true,
    executable,
    home: '',
    model: 'fake-model',
    effort: ''
  }
  await writeFile(
    join(userData, 'settings.json'),
    JSON.stringify({
      providers: {
        codex: config,
        // An installed Claude Code would open the model recommendations over the app.
        ...(process.platform === 'linux'
          ? { claude: { ...config, enabled: false, executable: '', model: '' } }
          : {}),
        opencode: { ...config, enabled: false, executable: '', model: '' }
      },
      // Tests that do not cover model recommendations start with the prompt already answered.
      'models.recommendationKey': 'codex:unknown'
    })
  )
}
