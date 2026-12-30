import { createContext, useContext } from 'react'

export interface CaptureIdeaOptions {
  projectId?: string | null
  description?: string
}

export type CaptureIdea = (options?: CaptureIdeaOptions) => void

export const CaptureIdeaContext = createContext<CaptureIdea | null>(null)

/** Opens the Idea capture dialog above the current workspace. */
export function useCaptureIdea(): CaptureIdea {
  const open = useContext(CaptureIdeaContext)
  if (!open) throw new Error('Idea capture is unavailable.')
  return open
}
