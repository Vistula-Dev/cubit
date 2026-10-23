export function DiffCounts({
  added,
  removed
}: {
  added: number
  removed: number
}): React.JSX.Element {
  return (
    <span className="inline-flex shrink-0 gap-2">
      <span className="text-kanban-done">+{added}</span>
      <span className="text-danger">-{removed}</span>
    </span>
  )
}
