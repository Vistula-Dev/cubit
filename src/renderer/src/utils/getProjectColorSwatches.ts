const projectColorVariables = [
  '--color-danger',
  '--color-kanban-attention',
  '--color-kanban-planning',
  '--color-kanban-done',
  '--color-kanban-running',
  '--color-kanban-review'
]

export function getProjectColorSwatches(): string[] {
  const styles = getComputedStyle(document.documentElement)
  return projectColorVariables.map((variable) => styles.getPropertyValue(variable).trim())
}
