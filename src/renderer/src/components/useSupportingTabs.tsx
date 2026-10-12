import { useState } from 'react'
import { arrayMove } from '@dnd-kit/sortable'
import type { SupportingPanelControls, SupportingPanelSection } from './supportingPanelContext'
import { SupportingPanelTabs, type PanelState, type PanelTabsProps } from './SupportingPanelTabs'

export function useSupportingTabs(
  contextKey: string,
  sections: SupportingPanelSection[],
  onShow: () => void
): { controls: SupportingPanelControls; tabs: React.ReactNode } {
  const [contexts, setContexts] = useState<Record<string, PanelState>>({})
  const initial: PanelState = {
    panels: sections
      .filter((section) => section.initial !== false)
      .map(({ id }) => ({ id, sectionId: id })),
    selected: sections.find((section) => section.initial !== false)?.id ?? null
  }
  const current = contexts[contextKey] ?? initial
  const update = (change: (state: PanelState) => PanelState): void =>
    setContexts((all) => ({ ...all, [contextKey]: change(all[contextKey] ?? initial) }))
  const close: PanelTabsProps['onClose'] = (id, mode) =>
    update((state) => {
      const index = state.panels.findIndex((panel) => panel.id === id)
      const panels = state.panels.filter((panel, position) =>
        mode === 'all'
          ? false
          : mode === 'others'
            ? panel.id === id
            : mode === 'right'
              ? position <= index
              : panel.id !== id
      )
      return {
        panels,
        selected: panels.some((panel) => panel.id === state.selected)
          ? state.selected
          : (panels[Math.max(0, index - 1)]?.id ?? panels[0]?.id ?? null)
      }
    })
  const controls: SupportingPanelControls = {
    show: (preview) => {
      const id = `preview:${preview.id ?? preview.title}`
      update((state) => ({
        panels: state.panels.some((panel) => panel.id === id)
          ? state.panels.map((panel) => (panel.id === id ? { ...panel, preview } : panel))
          : [...state.panels, { id, preview }],
        selected: id
      }))
      onShow()
    },
    replace: (preview) =>
      update((state) => ({
        ...state,
        panels: state.panels.map((panel) =>
          panel.id === state.selected && panel.preview ? { ...panel, preview } : panel
        )
      })),
    clear: () => {
      if (current.selected) close(current.selected)
    }
  }
  const panels = current.panels.flatMap((panel) => {
    const content = panel.preview ?? sections.find((section) => section.id === panel.sectionId)
    return content ? [{ ...content, ...panel }] : []
  })
  return {
    controls,
    tabs: (
      <SupportingPanelTabs
        key={contextKey}
        panels={panels}
        selected={current.selected}
        sections={sections}
        onSelect={(selected) => update((state) => ({ ...state, selected }))}
        onClose={close}
        onMove={(id, targetId) =>
          update((state) => {
            const from = state.panels.findIndex((panel) => panel.id === id)
            const to = state.panels.findIndex((panel) => panel.id === targetId)
            return from < 0 || to < 0
              ? state
              : { ...state, panels: arrayMove(state.panels, from, to) }
          })
        }
        onAdd={(section) =>
          update((state) => {
            const existing = state.panels.find((panel) => panel.sectionId === section.id)
            return {
              panels: existing
                ? state.panels
                : [...state.panels, { id: section.id, sectionId: section.id }],
              selected: existing?.id ?? section.id
            }
          })
        }
      />
    )
  }
}
