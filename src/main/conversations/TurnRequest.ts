import type { ConversationModelTarget } from '../../shared/modelTargets.ts'
import type { AttachmentPolicy } from '../../shared/attachmentPolicy.ts'
import type { ContextChip } from '../../shared/contextChips.ts'
import type {
  ConversationAttachment,
  ConversationPermission,
  ConversationSkill
} from '../../shared/conversations.ts'
import type { ExecutionInput } from '../../shared/ideas/executionInput.ts'
import type { SkillMethod } from '../../shared/skillMethods.ts'
import type { ContinuationEvidence } from './continuationRecords.ts'
import type { ConnectRuntime } from '../providers/RuntimeConnection.ts'

/** One message to an agent and everything that decides how its Turn runs. */
export interface TurnRequest {
  prompt: string
  cwd: string
  connect: ConnectRuntime
  /** The one source of what the agent may do. */
  permission: ConversationPermission
  /** The Work Item Run that this Turn belongs to. */
  run?: { id: string; target: ConversationModelTarget }
  /** Skills that the user mentioned, used when no method dispatches its own. */
  skills?: SkillInput[]
  method?: SkillMethod
  validateMethod?: () => Promise<void>
  /** Fails if the records behind this request changed or may no longer be used. */
  validateContext?: () => Promise<void>
  /** Records that the instructions mention but leave out, readable while the Turn runs. */
  evidence?: ContinuationEvidence
  executionInput?: ExecutionInput
  newAttempt?: boolean
  /** Nothing continues this Conversation, so its provider does not have to remember it. */
  singleTurn?: boolean
  planningIsAbsurd?: boolean
  developerInstructions?: string
  /** Optional catalog context limit fallback when the runtime reports neither max nor configured. */
  contextTokens?: number | null
  promptOrigin?: 'injected'
  context?: ContextChip[]
  attachments?: ConversationAttachment[]
  attachmentPolicy?: AttachmentPolicy
  saveAttachments?: (turnId: string, attachments: ConversationAttachment[]) => Promise<void>
}

/** A message for a Turn that is already running, which keeps its own branch, access and method. */
export interface SteerRequest extends Pick<
  TurnRequest,
  'prompt' | 'skills' | 'context' | 'attachments' | 'attachmentPolicy' | 'saveAttachments'
> {
  /** The id of the message, under which its attachments are saved. */
  id: string
  /** The Turn that the message was written for. */
  turnId: string
}

type SkillInput = ConversationSkill & { path: string }
