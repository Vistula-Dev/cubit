import { AsteriskIcon, GoogleLogoIcon, OpenAiLogoIcon, type Icon } from '@phosphor-icons/react'
import type { ProviderId } from '../../../../shared/providers'
import { OpenCodeIcon } from './OpenCodeIcon'

// Phosphor icons and the OpenCode mark share these props.
export const providerIcons: Record<ProviderId, Icon | typeof OpenCodeIcon> = {
  codex: OpenAiLogoIcon,
  claude: AsteriskIcon,
  antigravity: GoogleLogoIcon,
  opencode: OpenCodeIcon
}
