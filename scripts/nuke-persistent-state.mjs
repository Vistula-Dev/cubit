import { rmSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

const configDirectory =
  process.platform === 'win32'
    ? process.env.APPDATA
    : process.platform === 'darwin'
      ? join(homedir(), 'Library', 'Application Support')
      : (process.env.XDG_CONFIG_HOME ?? join(homedir(), '.config'))

if (!configDirectory) throw new Error('Could not locate the user configuration directory.')

const persistenceDirectory = join(configDirectory, 'cubit', 'persistence')
rmSync(persistenceDirectory, { recursive: true, force: true })
console.log(`Removed persistent state: ${persistenceDirectory}`)
