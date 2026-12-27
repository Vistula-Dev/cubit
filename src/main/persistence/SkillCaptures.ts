import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import {
  skillFilesSchema,
  type SkillFiles,
  capturedSkillSchema
} from '../../shared/skillMethods.ts'
import { writeFileAtomically } from './writeFileAtomically.ts'
import { errorCode } from '../errorCode.ts'

function digestOf(text: string): string {
  return createHash('sha256').update(text).digest('hex')
}

export class SkillCaptures {
  private readonly directory: string

  constructor(directory: string) {
    this.directory = join(directory, 'persistence', 'skill-captures')
  }

  private path(digest: string): string {
    return join(this.directory, capturedSkillSchema.shape.digest.parse(digest) + '.json')
  }

  async save(files: SkillFiles): Promise<string> {
    const text = JSON.stringify(skillFilesSchema.parse(files))
    const digest = digestOf(text)
    const path = this.path(digest)
    const stored = await readFile(path, 'utf8').catch((error) => {
      if (errorCode(error) !== 'ENOENT') throw error
      return null
    })
    // The digest names the content, so a file that differs is damaged.
    if (stored !== text) await writeFileAtomically(path, text)
    return digest
  }

  async read(digest: string): Promise<SkillFiles> {
    const text = await readFile(this.path(digest), 'utf8')
    if (digestOf(text) !== digest) throw new Error('Invalid stored skill capture.')
    return skillFilesSchema.parse(JSON.parse(text))
  }
}
