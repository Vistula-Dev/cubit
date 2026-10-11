import { createContext, useContext, type ReactNode } from 'react'

export interface SupportingPanelContent {
  title: string
  content: ReactNode
}

export interface SupportingPanelControls {
  show: (panel: SupportingPanelContent) => void
  replace: (panel: SupportingPanelContent) => void
  clear: () => void
}

export const SupportingPanelContext = createContext<SupportingPanelControls | null>(null)

export function useSupportingPanel(): SupportingPanelControls {
  const controls = useContext(SupportingPanelContext)
  if (!controls) throw new Error('Supporting panel is unavailable.')
  return controls
}
