import type { ProviderAPI } from '../shared/providers'
import type { RunAPI } from '../shared/runs'

declare global {
  interface Window {
    electron: { process: { versions: NodeJS.ProcessVersions } }
    api: { providers: ProviderAPI; runs: RunAPI }
  }
}
