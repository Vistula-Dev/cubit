export interface HistoryResult {
  repositories: { folder: string; name: string; tools: string[]; count: number; lastUsed: number }[]
  skipped: number
  invalid: number
}
export interface HistoryAPI {
  scan: () => Promise<HistoryResult>
  cancel: () => Promise<void>
  onProgress: (listener: (processed: number) => void) => () => void
}
