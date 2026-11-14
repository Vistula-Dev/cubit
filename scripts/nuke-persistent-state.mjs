import { resetPersistentState } from '../src/main/persistence/resetPersistentState.ts'
import { homedir } from 'node:os'
import { join } from 'node:path'

const configDirectory =
  process.platform === 'win32'
    ? process.env.APPDATA
    : process.platform === 'darwin'
      ? join(homedir(), 'Library', 'Application Support')
      : (process.env.XDG_CONFIG_HOME ?? join(homedir(), '.config'))

if (!configDirectory) throw new Error('Could not locate the user configuration directory.')

const userDataPath = join(configDirectory, 'cubit')
await resetPersistentState(userDataPath)
console.log(`Removed persistent state and settings: ${userDataPath}`)
