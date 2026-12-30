import type {
  Conversation,
  ConversationPermission,
  ConversationTurnRecord
} from '../../shared/conversations.ts'
import type { ConversationModelTarget } from '../../shared/modelTargets.ts'
import { providerNames } from '../../shared/providers.ts'
import type { Project, WorkItemData } from '../../shared/projects.ts'
import type {
  RetryActionMode,
  RetrySkillChange,
  RetryStage,
  RetrySummary
} from '../../shared/retrySummary.ts'
import type { CapturedSkill, SkillMethod } from '../../shared/skillMethods.ts'
import { canContinuePlanning } from '../../shared/workItems/planning.ts'
import type { Run } from '../../shared/workItems/runs.ts'
import { getWorkItemLifecycle } from '../../shared/workItems/workItemLifecycle.ts'
import { latestTimelineEntry } from '../../shared/workItems/workItemTimeline.ts'
import { currentBranch } from '../repository/git.ts'
import { UserFacingError } from '../UserFacingError.ts'
import { canRestartMethod } from './ConversationMethods.ts'
import { isPlanningConversation } from './conversationRecords.ts'
import type { ModelTargets } from './ModelTargets.ts'
import type { RuntimeConversation } from './RuntimeConversation.ts'
import { pathInCheckout, relocateMethodReadOnly } from './skills/relocateMethod.ts'
import type { WorkflowContext } from './workflows/WorkflowContext.ts'

function resolveStage(conversation: Conversation): RetryStage {
  if (conversation.purpose === 'implementation') return 'implementation'
  if (conversation.purpose === 'review') return 'review'
  if (isPlanningConversation(conversation)) return 'planning'
  throw new UserFacingError('Retry summary is only available for Work Item steps.')
}

function originalAttachedFiles(
  turns: readonly ConversationTurnRecord[],
  runId: string | null
): string[] {
  const latest = turns.at(-1)
  if (!latest) return []
  if (latest.attachmentNames.length > 0) return [...latest.attachmentNames]
  if (latest.promptOrigin === 'user') return []
  for (let index = turns.length - 2; index >= 0; index--) {
    const turn = turns[index]
    if (runId !== null && turn.runId !== runId) break
    if (turn.status === 'completed') break
    if (turn.attachmentNames.length > 0) return [...turn.attachmentNames]
    if (turn.promptOrigin === 'user') return []
  }
  return []
}

function inspectModel(
  models: ModelTargets,
  target: ConversationModelTarget | null
): RetrySummary['model'] {
  if (!target) {
    return { providerId: null, label: null, available: false, reason: 'No model is selected.' }
  }
  const { providerId } = target
  const available = models.find(target)
  const baseLabel = available?.name ?? `${target.modelId} · ${providerNames[target.providerId]}`
  const label = target.effort ? `${baseLabel} (${target.effort})` : baseLabel
  if (!available) {
    return { providerId, label, available: false, reason: `Model ${label} is no longer available.` }
  }
  if (target.effort && !available.efforts?.includes(target.effort)) {
    return {
      providerId,
      label,
      available: false,
      reason: `Reasoning effort ${target.effort} is no longer available for ${baseLabel}.`
    }
  }
  return { providerId, label, available: true, reason: null }
}

const accessLabels: Record<ConversationPermission, string> = {
  restricted: 'Restricted',
  alwaysAsk: 'Always ask',
  allowSafe: 'Allow safe',
  allowAll: 'Allow all'
}

function describeAccess(permission: ConversationPermission): RetrySummary['accessLevel'] {
  return { permission, label: accessLabels[permission] }
}

function formatMinutes(minutes: number): string {
  return minutes === 1 ? '1 minute' : `${minutes} minutes`
}

function describeHistory(
  stage: RetryStage,
  mode: RetryActionMode,
  retainedTurns: number
): { actionSummary: string; history: RetrySummary['history'] } {
  const turnWord = retainedTurns === 1 ? 'turn' : 'turns'
  if (mode === 'restartMethod') {
    if (stage === 'implementation') {
      return {
        actionSummary: 'Starts a new Run with the current skills.',
        history: {
          retainedTurns,
          continuesRun: false,
          description: retainedTurns
            ? `Starts a new Run; ${retainedTurns} earlier ${turnWord} stay in history.`
            : 'Starts a new Run.'
        }
      }
    }
    return {
      actionSummary: 'Starts a new Planning attempt with the current skills.',
      history: {
        retainedTurns,
        continuesRun: false,
        description: retainedTurns
          ? `Starts a new Planning attempt; ${retainedTurns} earlier ${turnWord} stay in history.`
          : 'Starts a new Planning attempt.'
      }
    }
  }
  if (stage === 'implementation') {
    return {
      actionSummary: 'Continues the same Run with the same method.',
      history: {
        retainedTurns,
        continuesRun: true,
        description: retainedTurns
          ? `Keeps ${retainedTurns} prior ${turnWord} in this Run.`
          : 'Continues this Run.'
      }
    }
  }
  if (stage === 'review') {
    return {
      actionSummary: 'Re-runs Project checks and Review with the same model.',
      history: {
        retainedTurns,
        continuesRun: false,
        description: retainedTurns
          ? `Starts a new Review Run using ${retainedTurns} prior review ${turnWord} as context.`
          : 'Starts a new Review Run.'
      }
    }
  }
  return {
    actionSummary: 'Continues this Planning conversation with the same method.',
    history: {
      retainedTurns,
      continuesRun: false,
      description: retainedTurns
        ? `Keeps ${retainedTurns} prior ${turnWord} in this Planning conversation.`
        : 'Continues this Planning conversation.'
    }
  }
}

function describeApprovals(
  session: RuntimeConversation,
  conversation: Conversation,
  stage: RetryStage,
  mode: RetryActionMode,
  run: Run | null
): RetrySummary['approvals'] {
  const hadSavedRunApprovals = conversation.turns.some(
    (turn) =>
      (run ? turn.runId === run.id : true) &&
      turn.activities.some(
        (activity) => activity.type === 'permission' && activity.title.includes('Allowed for Run')
      )
  )
  const afterRestart = !session.ranInCurrentProcess && conversation.turns.length > 0
  if (
    mode === 'resume' &&
    stage === 'implementation' &&
    run &&
    session.hasRunApprovalsFor(run.id)
  ) {
    return {
      status: 'stillApplies',
      message:
        'Approvals given with Allow for Run last until Cubit restarts and still apply to this Run.'
    }
  }
  if (afterRestart || (mode === 'resume' && hadSavedRunApprovals)) {
    return {
      status: 'lostAfterRestart',
      message:
        'Approvals given with Allow for Run last until Cubit restarts. Earlier approvals no longer apply.'
    }
  }
  if (mode === 'restartMethod' || stage === 'review') {
    return {
      status: 'notCarried',
      message:
        'Approvals given with Allow for Run last until Cubit restarts and do not apply to a new attempt.'
    }
  }
  if (stage === 'planning') {
    return {
      status: 'none',
      message:
        'Approvals given with Allow for Run last until Cubit restarts. Planning runs read-only without Run approvals.'
    }
  }
  return {
    status: 'none',
    message:
      'Approvals given with Allow for Run last until Cubit restarts. None are active for this Run.'
  }
}

function diffCapturedSkills(
  previous: readonly CapturedSkill[],
  next: readonly CapturedSkill[]
): RetrySkillChange[] {
  const keyOf = (skill: Pick<CapturedSkill, 'scope' | 'name'>): string =>
    `${skill.scope}:${skill.name}`
  const prevByKey = new Map(previous.map((skill) => [keyOf(skill), skill]))
  const nextByKey = new Map(next.map((skill) => [keyOf(skill), skill]))
  const changes: RetrySkillChange[] = []
  for (const skill of next) {
    const prior = prevByKey.get(keyOf(skill))
    if (!prior) changes.push({ name: skill.name, kind: 'added' })
    else if (prior.digest !== skill.digest) changes.push({ name: skill.name, kind: 'updated' })
  }
  for (const skill of previous) {
    if (!nextByKey.has(keyOf(skill))) changes.push({ name: skill.name, kind: 'removed' })
  }
  return changes
}

async function inspectBranch(
  context: WorkflowContext,
  conversation: Conversation,
  item: WorkItemData,
  stage: RetryStage
): Promise<{ cwd: string | null; branch: RetrySummary['branch'] }> {
  if (stage === 'implementation' || stage === 'review') {
    if (!item.workspace) {
      return {
        cwd: null,
        branch: {
          name: null,
          available: false,
          reason: 'Work Item workspace is unavailable.'
        }
      }
    }
    try {
      const cwd = await context.dependencies.workItemDirectory(item.id)
      const branchName = (await currentBranch(cwd)) || item.workspace.branch
      if (stage === 'review' && branchName !== item.workspace.branch) {
        return {
          cwd,
          branch: {
            name: branchName,
            available: false,
            reason: `Return to branch ${item.workspace.branch} before reviewing.`
          }
        }
      }
      return { cwd, branch: { name: branchName, available: true, reason: null } }
    } catch {
      return {
        cwd: null,
        branch: {
          name: item.workspace.branch,
          available: false,
          reason: `Branch ${item.workspace.branch} is unavailable.`
        }
      }
    }
  }
  try {
    const cwd = await context.directories.forConversation(conversation)
    const branchName = (await currentBranch(cwd)) || item.workspace?.branch || 'current branch'
    return { cwd, branch: { name: branchName, available: true, reason: null } }
  } catch {
    return {
      cwd: null,
      branch: {
        name: item.workspace?.branch ?? null,
        available: false,
        reason: 'Project repository branch is unavailable.'
      }
    }
  }
}

async function inspectMethod(
  context: WorkflowContext,
  conversation: Conversation,
  item: WorkItemData,
  project: Project | undefined,
  stage: RetryStage,
  mode: RetryActionMode,
  run: Run | null,
  cwd: string | null
): Promise<RetrySummary['method']> {
  if (stage === 'review') {
    return {
      label: 'Default review (no skills)',
      skills: [],
      changes: [],
      available: true,
      reason: null
    }
  }
  const pinned: SkillMethod | undefined =
    stage === 'implementation'
      ? (run?.executionInput?.methods.implementation ??
        run?.method ??
        conversation.turns.findLast((turn) => turn.method)?.method)
      : (conversation.turns.findLast((turn) => turn.method)?.method ??
        item.executionInput?.methods.planning)

  let relocatedPinned = pinned
  let relocationError: string | null = null
  if (pinned && cwd) {
    try {
      relocatedPinned = await relocateMethodReadOnly(
        context.methods.skillMethods.captures,
        pinned,
        project?.repositoryLocation,
        cwd
      )
    } catch {
      relocationError = 'Pinned method capture could not be read.'
    }
  }

  if (mode === 'resume') {
    const skills = relocatedPinned?.selected.map(({ name }) => name) ?? []
    const label = skills.length ? skills.join(', ') : 'Default (no skills)'
    if (relocationError) {
      return { label, skills, changes: [], available: false, reason: relocationError }
    }
    if (!relocatedPinned?.selected.length) {
      return { label, skills, changes: [], available: true, reason: null }
    }
    const inspection = await context.methods.skillMethods.inspectPinned(relocatedPinned)
    if (inspection.unavailable.length) {
      return {
        label,
        skills,
        changes: [],
        available: false,
        reason: inspection.unavailable.map(({ reason }) => reason).join(' ')
      }
    }
    if (inspection.changed.length) {
      return {
        label,
        skills,
        changes: inspection.changed.map((name) => ({ name, kind: 'updated' })),
        available: false,
        reason: `Pinned skill ${inspection.changed.join(', ')} changed. Use Restart with current skills to start a new attempt.`
      }
    }
    return { label, skills, changes: [], available: true, reason: null }
  }

  const pinnedSkills = relocatedPinned?.selected ?? []
  const preset = project?.skillPreset
  if (!preset) {
    return {
      label: 'Default (no skills)',
      skills: [],
      changes: pinnedSkills.map(({ name }) => ({ name, kind: 'removed' })),
      available: true,
      reason: null
    }
  }
  const selection = preset.selections[stage]
  if (!selection) {
    return {
      label: `Missing ${stage} preset skill`,
      skills: [],
      changes: pinnedSkills.map(({ name }) => ({ name, kind: 'removed' })),
      available: false,
      reason: `Select an available ${stage} method in the Project preset.`
    }
  }
  const selectedPath =
    (project && cwd && pathInCheckout(project.repositoryLocation, selection.path, cwd)) ||
    selection.path
  const selectedResult = await context.methods.skillMethods.inspectSelectedSkill(
    { ...selection, path: selectedPath },
    stage
  )
  if (!selectedResult.ok) {
    return {
      label: selection.name,
      skills: [selection.name],
      changes: [],
      available: false,
      reason: selectedResult.reason
    }
  }
  const nextCaptured: CapturedSkill[] = [selectedResult.captured]
  for (const helperName of selectedResult.helpers) {
    const pinnedHelper = pinnedSkills.find(({ name }) => name === helperName)
    if (!pinnedHelper) continue
    const helperResult = await context.methods.skillMethods.inspectSelectedSkill(pinnedHelper, null)
    if (!helperResult.ok) {
      return {
        label: [selection.name, helperName].join(', '),
        skills: [selection.name, helperName],
        changes: [],
        available: false,
        reason: helperResult.reason
      }
    }
    nextCaptured.push(helperResult.captured)
  }
  const skills = nextCaptured.map(({ name }) => name)
  return {
    label: skills.join(', '),
    skills,
    changes: diffCapturedSkills(pinnedSkills, nextCaptured),
    available: true,
    reason: null
  }
}

/** Computes a read-only summary of what Resume or Restart with current skills will keep or change. */
export async function buildRetrySummary(
  context: WorkflowContext,
  session: RuntimeConversation,
  mode: RetryActionMode,
  isBusy: boolean
): Promise<RetrySummary> {
  const conversation = await context.sessions.describe(session.projection())
  if (conversation.sourceIdeaId) {
    throw new UserFacingError(
      'Generation method history is read-only. Continue the original Idea Conversation.'
    )
  }
  if (!conversation.workItemId) {
    throw new UserFacingError('Retry summary is only available for Work Item steps.')
  }
  const stage = resolveStage(conversation)
  const state = await context.store.state()
  const item = state.workItems.find(({ id }) => id === conversation.workItemId)
  if (!item) throw new UserFacingError('Work Item was not found.')
  const project = state.projects.find(({ id }) => id === item.projectId)
  const run =
    stage === 'implementation'
      ? (conversation.implementationRun ?? null)
      : stage === 'review'
        ? (conversation.reviewRun ?? null)
        : null
  const latestTurn = conversation.turns.at(-1) ?? null
  const blockers: string[] = []

  if (isBusy) blockers.push('Another Turn or action is already running.')

  if (mode === 'restartMethod') {
    if (stage === 'review') {
      blockers.push('Review does not support restarting with current skills.')
    } else if (!canRestartMethod(conversation, item)) {
      blockers.push(
        `${stage === 'planning' ? 'Planning' : 'Implementation'} cannot restart with current skills at the current Stage.`
      )
    } else if (stage === 'planning' && !latestTimelineEntry(item.timeline, 'planning_requested')) {
      blockers.push('Planning has no previous start settings to restart.')
    } else if (stage === 'implementation' && !run) {
      blockers.push('Implementation cannot restart without an active Run.')
    }
  } else if (stage === 'planning') {
    if (!canContinuePlanning(item)) {
      blockers.push('Start planning from the Work Item to generate a difficulty estimate.')
    }
    if (!latestTurn || (latestTurn.status !== 'failed' && latestTurn.status !== 'interrupted')) {
      blockers.push('Planning cannot be resumed now.')
    }
  } else if (stage === 'implementation') {
    if (
      !run ||
      !latestTurn ||
      (latestTurn.status !== 'failed' && latestTurn.status !== 'interrupted')
    ) {
      blockers.push('Implementation cannot be resumed now.')
    }
  } else if (getWorkItemLifecycle(item.timeline, item.implementationRuns) !== 'review') {
    blockers.push('Accept implementation before reviewing.')
  }

  const planningRequest =
    stage === 'planning' && mode === 'restartMethod'
      ? latestTimelineEntry(item.timeline, 'planning_requested')?.payload
      : undefined
  const target =
    stage === 'implementation'
      ? (run?.profile.target ?? conversation.target)
      : stage === 'review'
        ? (conversation.target ?? run?.profile.target ?? null)
        : (planningRequest?.planningTarget ?? conversation.target)
  const model = inspectModel(context.models, target)
  if (!model.available && model.reason) blockers.push(model.reason)
  if (planningRequest) {
    const estimateCheck = inspectModel(context.models, planningRequest.estimateTarget)
    if (!estimateCheck.available && estimateCheck.reason) {
      if (model.available) {
        model.available = false
        model.reason = estimateCheck.reason
      }
      blockers.push(estimateCheck.reason)
    }
  }

  const { cwd, branch } = await inspectBranch(context, conversation, item, stage)
  if (!branch.available && branch.reason) blockers.push(branch.reason)

  const method = await inspectMethod(context, conversation, item, project, stage, mode, run, cwd)
  if (!method.available && method.reason) blockers.push(method.reason)

  const { actionSummary, history } = describeHistory(stage, mode, conversation.turns.length)
  const wallClockMinutes =
    stage === 'planning'
      ? null
      : (run?.profile.executionLimits.wallClockMinutes ?? (stage === 'review' ? 90 : null))
  const timeLimit: RetrySummary['timeLimit'] =
    wallClockMinutes === null
      ? { wallClockMinutes: null, restartsPerTurn: false, label: 'No limit' }
      : {
          wallClockMinutes,
          restartsPerTurn: true,
          label: formatMinutes(wallClockMinutes)
        }

  const accessLevel: RetrySummary['accessLevel'] =
    stage === 'planning'
      ? { permission: 'restricted', label: 'Restricted (read-only)' }
      : describeAccess(conversation.permission ?? 'allowAll')

  const uniqueBlockers = [...new Set(blockers)]

  return {
    mode,
    stage,
    actionSummary,
    expectedTurnId: latestTurn?.id ?? null,
    history,
    workspaceChangesNote: 'Files changed so far are kept.',
    attachments: {
      files: originalAttachedFiles(
        conversation.turns,
        stage === 'implementation' ? (run?.id ?? null) : null
      ),
      resent: false
    },
    model,
    method,
    branch,
    accessLevel,
    timeLimit,
    approvals: describeApprovals(session, conversation, stage, mode, run),
    available: uniqueBlockers.length === 0,
    blockers: uniqueBlockers
  }
}
