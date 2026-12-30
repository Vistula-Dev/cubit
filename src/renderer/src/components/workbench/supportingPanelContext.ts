import { createContext, useContext, type ReactNode } from 'react'

export interface SupportingPanelContent {
  id?: string
  title: string
  content: ReactNode
}

export interface SupportingPanelSection extends SupportingPanelContent {
  id: string
  initial?: boolean
  disabledReason?: string
}

export interface SupportingPanelControls {
  show: (panel: SupportingPanelContent) => void
  replace: (panel: SupportingPanelContent) => void
  clear: () => void
}

export const SupportingPanelVisible = createContext(false)
export const SupportingPanelContext = createContext<SupportingPanelControls | null>(null)

export function useSupportingPanel(): SupportingPanelControls {
  const controls = useContext(SupportingPanelContext)
  if (!controls) throw new Error('Supporting panel is unavailable.')
  return controls
}
