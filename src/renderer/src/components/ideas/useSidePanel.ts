import { z } from 'zod'
import { useTabValue } from '../workbench/tabContext'

const panelSchema = z.object({ beside: z.boolean(), over: z.boolean() }).strict()
/** Whether a panel is open beside the text of a wide view, and over the text of a narrow one. */
type PanelState = z.infer<typeof panelSchema>
const initialPanel: PanelState = { beside: true, over: false }

export interface SidePanelControls {
  open: boolean
  /** The view is too narrow for a column, so the open panel covers part of the text. */
  over: boolean
  setOpen: (open: boolean) => void
}

/** The state of one panel, which each view of the record keeps for itself. */
export function useSidePanel(key: string, wide: boolean): SidePanelControls {
  const [state, setState] = useTabValue(key, panelSchema, initialPanel)
  const place = wide ? 'beside' : 'over'
  return {
    open: state[place],
    over: !wide,
    setOpen: (open) => setState((current) => ({ ...current, [place]: open }))
  }
}
