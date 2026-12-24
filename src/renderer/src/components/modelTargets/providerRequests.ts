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
      if (reply.ok) entry.expires = Date.now() + refreshLifetimeMs
      else forget()
    }, forget)
    return entry.reply
  }
}
