import type { ConversationReply, ConversationRequest } from '../../../shared/conversations.ts'
import {
  presetSteps,
  type InstalledSkill,
  type SkillCompatibility,
  type SkillPreset
} from '../../../shared/skillMethods.ts'
import { rejectChange, type SavedState } from '../../persistence/SavedState.ts'
import type { SkillCatalog } from './SkillCatalog.ts'
import { SkillMethodError } from './SkillMethodError.ts'
import type { SkillMethods } from './SkillMethods.ts'

export type PresetRequest = Extract<
  ConversationRequest,
  { action: 'readPreset' | 'selectPresetSkill' | 'selectPreset' }
>

const staleMessage = 'Preset changed. Reload before editing.'

/** The skill that each Stage of a Project uses. */
export class SkillPresets {
  private readonly catalog: SkillCatalog
  private readonly packages: SkillMethods
  private readonly store: SavedState

  constructor(catalog: SkillCatalog, packages: SkillMethods, store: SavedState) {
    this.catalog = catalog
    this.packages = packages
    this.store = store
  }

  async request(request: PresetRequest): Promise<ConversationReply<PresetRequest['action']>> {
    const project = (await this.store.state()).projects.find(({ id }) => id === request.projectId)
    if (!project) throw new SkillMethodError('Project was not found.')
    const catalog = await this.catalog.load(project.id, request.target, { reload: true })
    const compatibility = await Promise.all(
      catalog
        .filter(({ userInvocable }) => userInvocable !== false)
        .map(async (skill) => ({ skill, ...(await this.packages.inspect(skill, catalog)) }))
    )
    const saved = project.skillPreset
    let preset = saved ?? defaultPreset(catalog, 'Matt')
    if (request.action !== 'readPreset') {
      const revision = saved?.revision ?? 0
      if (request.revision !== revision) throw new SkillMethodError(staleMessage)
      preset =
        request.action === 'selectPreset'
          ? defaultPreset(catalog, request.name)
          : withSkill(preset, request, compatibility)
      preset.revision = revision + 1
      await this.save(project.id, revision, preset)
    }
    return {
      ok: true,
      conversation: null,
      preset,
      compatibility,
      presetConfigured: !!saved || request.action !== 'readPreset'
    }
  }

  private async save(projectId: string, revision: number, preset: SkillPreset): Promise<void> {
    await this.store.updateOrReject((state) => {
      const project = state.projects.find(({ id }) => id === projectId)
      if (!project || (project.skillPreset?.revision ?? 0) !== revision)
        return rejectChange(staleMessage)
      return {
        ok: true,
        value: {
          ...state,
          projects: state.projects.map((item) =>
            item.id === projectId ? { ...item, skillPreset: preset } : item
          )
        }
      }
    })
  }
}

function defaultPreset(catalog: InstalledSkill[], name: SkillPreset['name']): SkillPreset {
  return {
    name,
    version: 1,
    revision: 1,
    selections: Object.fromEntries(
      presetSteps(name).flatMap(({ slot, skill }) => {
        const matching = catalog.filter(
          ({ name, userInvocable }) => name === skill && userInvocable !== false
        )
        return matching.length === 1 ? [[slot, matching[0]]] : []
      })
    )
  }
}

function withSkill(
  preset: SkillPreset,
  { skillId, slot }: Extract<PresetRequest, { action: 'selectPresetSkill' }>,
  compatibility: SkillCompatibility[]
): SkillPreset {
  const candidate = compatibility.find(({ skill }) => skill.id === skillId)
  if (!candidate || candidate.errors.length || !candidate.slots.includes(slot))
    throw new SkillMethodError(
      candidate?.errors.join(' ') || 'Selected skill has no compatible slot contract.'
    )
  return { ...preset, selections: { ...preset.selections, [slot]: candidate.skill } }
}
