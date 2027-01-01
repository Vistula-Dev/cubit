import {
  attachmentField,
  attachmentIdOf,
  draftAttachmentSchema,
  type DraftAttachment
} from '../../../../../shared/draftAttachments.ts'
import type { JsonValue } from '../../../../../shared/drafts.ts'
import type { SharedDraft } from '../../workbench/SharedDraft.ts'
import { byPosition, type AttachmentList, type ListedAttachment } from './AttachmentList.ts'

/** The files in the shared message draft of a Conversation, which all its views show. */
export class SharedAttachmentList implements AttachmentList {
  readonly subscribe: AttachmentList['subscribe']
  readonly flush: AttachmentList['flush']
  private readonly draft: SharedDraft
  private listed: ListedAttachment[] = []
  private values: (JsonValue | undefined)[] = []

  constructor(draft: SharedDraft) {
    this.draft = draft
    this.subscribe = draft.subscribe
    this.flush = draft.flush
  }

  read = (): ListedAttachment[] => {
    const fields = this.draft.fields().filter((field) => attachmentIdOf(field) !== undefined)
    const values = fields.map((field) => this.draft.read(field))
    if (
      values.length === this.values.length &&
      values.every((value, index) => value === this.values[index])
    )
      return this.listed
    this.values = values
    this.listed = fields
      .flatMap((field, index) => {
        const id = attachmentIdOf(field)
        const { data } = draftAttachmentSchema.safeParse(values[index])
        return id && data ? [{ id, ...data }] : []
      })
      .sort(byPosition)
    return this.listed
  }

  set = (id: string, file: DraftAttachment): void =>
    this.draft.setValue(attachmentField(id), { ...file }, null)

  take = async (ids: string[]): Promise<string[]> => {
    const taken = await this.draft.take(ids.map(attachmentField))
    return Object.keys(taken).flatMap((field) => attachmentIdOf(field) ?? [])
  }
}
