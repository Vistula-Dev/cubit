import type { ProviderRequest, ProviderReply, ProviderId } from '../../../../shared/providers'

const refreshLifetimeMs = 5000
export function providerRequests(request: (input: ProviderRequest) => Promise<ProviderReply>) {
  const refreshes = new Map<ProviderId, { reply: Promise<ProviderReply>; expires: number }>()
  return (input: ProviderRequest): Promise<ProviderReply> => {
    if (input.action !== 'refresh') {
      if ('id' in input) refreshes.delete(input.id)
      return request(input)
    }
    const { id } = input
    const existing = refreshes.get(id)
    if (existing && existing.expires > Date.now()) return existing.reply
    const entry = { reply: request(input), expires: Infinity }
    refreshes.set(id, entry)
    const forget = (): void => {
      if (refreshes.get(id) === entry) refreshes.delete(id)
    }
    void entry.reply.then((reply) => {
      // A failed check also replies ok, and must be retried once the user has fixed its cause.
      if (reply.ok && reply.statuses.some((status) => status.id === id && status.available))
        entry.expires = Date.now() + refreshLifetimeMs
      else forget()
    }, forget)
    return entry.reply
  }
}
