import { z } from 'zod'

function panelSchema(open: boolean, size: number): z.ZodType<PanelState> {
  return z
    .object({ open: z.boolean().catch(open), size: z.number().catch(size) })
    .catch({ open, size })
}

export interface PanelState {
  open: boolean
  size: number
}

export const defaultPanelSizes = { navigation: 224, support: 288, terminal: 192 }

const panelsSchema = z.object({
  navigation: panelSchema(true, defaultPanelSizes.navigation),
  support: panelSchema(true, defaultPanelSizes.support),
  terminal: panelSchema(false, defaultPanelSizes.terminal),
  terminalMaximized: z.boolean().catch(false)
})
export type PanelsState = z.infer<typeof panelsSchema>

const focusTargetSchema = z.object({
  region: z.enum(['navigation', 'tabs', 'editor', 'support', 'terminal']),
  /** The accessible name of the focused control, or empty for the region itself. */
  name: z.string(),
  /** Its position among the controls of the region with the same name. */
  index: z.number().int().nonnegative()
})
export type FocusTarget = z.infer<typeof focusTargetSchema>

const defaultPanels = panelsSchema.parse({})

/** What one window remembers besides its tabs. Damaged parts return to their defaults. */
export const windowStateSchema = z.object({
  panels: panelsSchema.catch(defaultPanels),
  /** The shell of the selected terminal in each Project. The process itself ends with Cubit. */
  selectedShells: z.record(z.string(), z.string()).catch({}),
  focus: focusTargetSchema.optional().catch(undefined)
})
export type WindowState = z.infer<typeof windowStateSchema>

export const defaultWindowState: WindowState = { panels: defaultPanels, selectedShells: {} }

/** A new floating window shows only its views until the user opens a panel there. */
export const floatingWindowState: WindowState = {
  ...defaultWindowState,
  panels: {
    ...defaultPanels,
    navigation: { ...defaultPanels.navigation, open: false },
    support: { ...defaultPanels.support, open: false }
  }
}
