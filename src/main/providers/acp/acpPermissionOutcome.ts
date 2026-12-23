interface PermissionOption {
  optionId: string
  kind?: string
}

export interface AcpPermissionOutcome {
  outcome: { outcome: 'selected'; optionId: string } | { outcome: 'cancelled' }
}

/** Answers a request once. Without a matching option it is cancelled, never answered otherwise. */
export function acpPermissionOutcome(
  options: PermissionOption[],
  allow: boolean
): AcpPermissionOutcome {
  const kind = allow ? 'allow_once' : 'reject_once'
  const option = options.find((entry) => entry.kind === kind)
  return {
    outcome: option ? { outcome: 'selected', optionId: option.optionId } : { outcome: 'cancelled' }
  }
}
