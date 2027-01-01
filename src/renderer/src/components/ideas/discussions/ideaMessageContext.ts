import { createContext } from 'react'
import type { IdeaSource } from '../../../../../shared/ideas/ideas'

/** A finished message of an Idea discussion. */
export interface IdeaMessage {
  source: IdeaSource
  /** Whether its Turn completed. Only then can the message be evidence. */
  recordable: boolean
}

/** What is recorded in an Idea from a message. */
export interface MessageEvidence {
  source: IdeaSource
  /** The selected part of the message. Missing if the whole message is used. */
  passage?: string
}

export type RecordKind = 'decision' | 'finding' | 'question'

export interface IdeaMessageActionsValue {
  /** Missing in an archived Idea, where messages can only be copied. */
  record?: (kind: RecordKind, evidence: MessageEvidence) => void
}

/** Present only in Idea discussions. Messages elsewhere have no Idea actions. */
export const IdeaMessageContext = createContext<IdeaMessageActionsValue | null>(null)
