/** No effort leaves the choice to the harness. */
export function effortLabel(effort: string | null): string {
  if (!effort) return 'Default'
  return effort === 'xhigh' ? 'Extra High' : effort[0].toUpperCase() + effort.slice(1)
}
