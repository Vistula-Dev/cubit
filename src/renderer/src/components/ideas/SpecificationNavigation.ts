/** A heading of the document: a fixed section or the ID of a requirement. */
export type SpecificationPart = string

/**
 * Where the reader of one Specification view is. Rows subscribe to their own part, so selecting a
 * requirement or scrolling redraws only what is marked.
 */
export class SpecificationNavigation {
  private selected: string | null = null
  private reading: SpecificationPart | null = null
  private readonly listeners = new Set<() => void>()

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }
  /** The requirement that the details panel describes. */
  getSelected = (): string | null => this.selected
  /** The part at the top of the visible text. */
  getReading = (): SpecificationPart | null => this.reading

  select(requirementId: string): void {
    if (this.selected === requirementId) return
    this.selected = requirementId
    this.notify()
  }

  read(part: SpecificationPart): void {
    if (this.reading === part) return
    this.reading = part
    this.notify()
  }

  private notify(): void {
    this.listeners.forEach((listener) => listener())
  }
}
