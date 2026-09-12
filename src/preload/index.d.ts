import type { ProviderAPI } from '../shared/providers'

declare global {
  interface Window {
    electron: { process: { versions: NodeJS.ProcessVersions } }
    api: { providers: ProviderAPI }
  }
}
