import { realpath } from 'node:fs/promises'
import { git } from '../repository/git.ts'
import { SendRefusedError } from './SendRefusedError.ts'

/** The Conversation whose Turn uses a checkout. */
export interface CheckoutUser {
  readonly id: string
  readonly title: string
  whenFinished: () => Promise<void>
}

export interface CheckoutUse {
  /** Refuses to switch the branch under the Turn of another Conversation. */
  assertCanSwitch: () => void
}

interface ActiveUse {
  user: CheckoutUser
  access: 'read' | 'write'
  /** The Turn ended, and only its changes are still being recorded. */
  ended: boolean
  released: Promise<void>
}

/** Lets one Conversation at a time write in a checkout, while any number of others read it. */
export class CheckoutGuard {
  private readonly uses = new Map<string, Set<ActiveUse>>()
  private readonly changesRecorded: (conversationId: string) => Promise<void>

  constructor(changesRecorded: (conversationId: string) => Promise<void>) {
    this.changesRecorded = changesRecorded
  }

  /**
   * Starts a Turn that uses the checkout until it has ended and its changes are recorded. If the
   * start fails without a Turn, the checkout is free again.
   */
  async use<T>(
    cwd: string,
    user: CheckoutUser,
    access: ActiveUse['access'],
    start: (use: CheckoutUse) => Promise<T>
  ): Promise<T> {
    const checkout = await realCheckout(cwd)
    if (access === 'write') await this.waitForWriter(checkout, user)
    const { promise: released, resolve: release } = Promise.withResolvers<void>()
    const use: ActiveUse = { user, access, ended: false, released }
    const uses = this.uses.get(checkout) ?? new Set()
    this.uses.set(checkout, uses.add(use))
    try {
      return await start({
        assertCanSwitch: () => {
          const other = this.others(checkout, user).find(({ ended }) => !ended)
          if (other) throw busy(other)
        }
      })
    } finally {
      void user
        .whenFinished()
        .then(() => {
          use.ended = true
          return this.changesRecorded(user.id)
        })
        .finally(() => {
          uses.delete(use)
          if (!uses.size && this.uses.get(checkout) === uses) this.uses.delete(checkout)
          release()
        })
    }
  }

  /** Refuses while another Turn writes. One that has just ended only delays the next. */
  private async waitForWriter(checkout: string, user: CheckoutUser): Promise<void> {
    for (;;) {
      const writer = this.others(checkout, user).find(({ access }) => access === 'write')
      if (!writer) return
      if (!writer.ended) throw busy(writer)
      await writer.released
    }
  }

  private others(checkout: string, user: CheckoutUser): ActiveUse[] {
    return [...(this.uses.get(checkout) ?? [])].filter((use) => use.user.id !== user.id)
  }
}

function busy({ user: { id, title } }: ActiveUse): SendRefusedError {
  return new SendRefusedError({ kind: 'checkoutBusy', conversation: { id, title } })
}

/** The root of the worktree that contains a directory, without links in its path. */
async function realCheckout(cwd: string): Promise<string> {
  const root = await git(cwd, ['rev-parse', '--show-toplevel']).catch(() => cwd)
  return realpath(root.trim())
}
