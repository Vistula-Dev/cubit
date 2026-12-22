import type { AppApi } from '../shared/appApi'

declare global {
  interface Window {
    api: AppApi
  }
}
