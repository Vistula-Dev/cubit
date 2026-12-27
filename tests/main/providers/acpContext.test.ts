import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'
import { ContextMeasurements } from '../../../src/main/providers/ContextMeasurements.ts'
import { AcpContextScope } from '../../../src/main/providers/acp/AcpContextScope.ts'
import {
  acpSelectedModel,
  acpThreadContext,
  trackAcpContext
} from '../../../src/main/providers/acp/acpContext.ts'
import { AntigravityProcess } from '../../../src/main/providers/antigravity/AntigravityProcess.ts'
import {
  antigravityEnvironment,
  openCodeEnvironment
} from '../../../src/main/providers/discovery.ts'
import { OpenCodeProcess } from '../../../src/main/providers/openCode/OpenCodeProcess.ts'
import type { AcpContractConfig } from '../../support/fakes/acpContext.ts'
import { measured, recordCompactions, runTurn } from '../../support/threadContext.ts'

const acpFixtureScript = join(process.cwd(), 'tests', 'support', 'fakes', 'acpContext.ts')
const unknown = { status: 'unknown' }
const unsupported = { status: 'unsupported' }

async function openOpenCode(
  context: TestContext,
  config: Partial<AcpContractConfig>,
  options: {
    env?: NodeJS.ProcessEnv
    model?: string
    opencodeJson?: object
    opencodeJsonc?: string
    userOpencodeJson?: object
  } = {}
): Promise<{
  runtime: OpenCodeProcess
  cwd: string
  threadId: string
  promptLog: string
}> {
  const cwd = await mkdtemp(join(tmpdir(), 'cubit-opencode-ctx-'))
  const xdgConfig = join(cwd, '.xdg-config')
  const promptLog = join(cwd, 'prompts.jsonl')
  if (options.opencodeJson) {
    await writeFile(join(cwd, 'opencode.json'), JSON.stringify(options.opencodeJson))
  }
  if (options.opencodeJsonc) {
    await writeFile(join(cwd, 'opencode.jsonc'), options.opencodeJsonc)
  }
  if (options.userOpencodeJson) {
    await mkdir(join(xdgConfig, 'opencode'), { recursive: true })
    await writeFile(
      join(xdgConfig, 'opencode', 'opencode.json'),
      JSON.stringify(options.userOpencodeJson)
    )
  }
  const runtime = new OpenCodeProcess({
    executable: process.execPath,
    args: [acpFixtureScript],
    env: {
      ...process.env,
      XDG_CONFIG_HOME: xdgConfig,
      ...options.env,
      ACP_CONTRACT_CONFIG: JSON.stringify({ ...config, promptLogPath: promptLog })
    }
  })
  context.after(async () => {
    await runtime.stop()
    await rm(cwd, { recursive: true, force: true })
  })
  const { id: threadId } = await runtime.openThread({
    cwd,
    sandbox: 'read-only',
    approvalPolicy: 'never',
    model: options.model
  })
  return { runtime, cwd, threadId, promptLog }
}

async function loggedPrompts(
  promptLog: string
): Promise<Array<{ sessionId: string; text: string }>> {
  const raw = await readFile(promptLog, 'utf8').catch(() => '')
  return raw
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line) as { sessionId: string; text: string })
}

test('ACP context tracking handles full, partial, zero, and malformed usage_update payloads', () => {
  const contexts = new ContextMeasurements()
  contexts.open('s1', 'model-a')

  trackAcpContext(contexts, 's1', {
    sessionUpdate: 'usage_update',
    used: 5_000,
    size: 32_000,
    cost: { amount: 0.01, currency: 'USD' },
    _meta: { antigravity: { turnUsage: { inputTokens: 4_000 } } }
  })
  assert.deepEqual(
    acpThreadContext(
      contexts,
      { threadId: 's1', cwd: '.', model: 'model-a' },
      {
        automatic: 'supported',
        manual: 'unknown'
      }
    ),
    {
      maximum: measured(32_000),
      configured: unsupported,
      threshold: unsupported,
      used: measured(5_000),
      compaction: { automatic: 'supported', manual: 'unknown', background: 'unknown' }
    }
  )

  // A size of zero means the model limit is unknown, never 0 tokens.
  trackAcpContext(contexts, 's1', { sessionUpdate: 'usage_update', used: 6_500, size: 0 })
  assert.deepEqual(contexts.read('s1', 'model-a'), { used: 6_500 })

  // A partial update with only used keeps used and leaves maximum unknown.
  trackAcpContext(contexts, 's1', { sessionUpdate: 'usage_update', used: 0 })
  assert.deepEqual(contexts.read('s1', 'model-a'), { used: 0 })

  // A partial update with only size records maximum and leaves used unknown.
  trackAcpContext(contexts, 's1', { sessionUpdate: 'usage_update', size: 128_000 })
  assert.deepEqual(contexts.read('s1', 'model-a'), { maximum: 128_000 })

  // Malformed or negative usage updates do not clobber valid measurements.
  trackAcpContext(contexts, 's1', { sessionUpdate: 'usage_update', used: -5, size: -10 })
  assert.deepEqual(contexts.read('s1', 'model-a'), { maximum: 128_000 })
})

test('ACP available_commands_update distinguishes unknown, supported, and unsupported', () => {
  const contexts = new ContextMeasurements()
  contexts.open('s1', 'model-a')
  assert.equal(contexts.compactionCommand('s1'), 'unknown')

  trackAcpContext(contexts, 's1', {
    sessionUpdate: 'available_commands_update',
    availableCommands: [{ name: 'usage' }]
  })
  assert.equal(contexts.compactionCommand('s1'), 'unsupported')

  trackAcpContext(contexts, 's1', {
    sessionUpdate: 'available_commands_update',
    availableCommands: [{ name: '/compact' }, { name: 'usage' }]
  })
  assert.equal(contexts.compactionCommand('s1'), 'supported')

  // Switching models drops stale token readings while keeping announced commands.
  trackAcpContext(contexts, 's1', { sessionUpdate: 'usage_update', used: 4_000, size: 64_000 })
  contexts.selectModel('s1', 'model-b')
  assert.deepEqual(contexts.read('s1', 'model-b'), {})
  assert.equal(contexts.compactionCommand('s1'), 'supported')

  // A later command update removing compact revokes manual compaction support.
  trackAcpContext(contexts, 's1', {
    sessionUpdate: 'available_commands_update',
    availableCommands: []
  })
  assert.equal(contexts.compactionCommand('s1'), 'unsupported')
})

test('acpSelectedModel extracts the active model from ACP configOptions', () => {
  assert.equal(
    acpSelectedModel([
      { id: 'mode', category: 'mode', type: 'select', currentValue: 'build' },
      { id: 'model', category: 'model', type: 'select', currentValue: 'opencode/big-pickle' }
    ]),
    'opencode/big-pickle'
  )
  assert.equal(
    acpSelectedModel([{ id: 'custom-id', category: 'model', currentValue: '  gemini-3-flash  ' }]),
    'gemini-3-flash'
  )
  assert.equal(acpSelectedModel([{ id: 'model', currentValue: '   ' }]), undefined)
  assert.equal(acpSelectedModel(undefined), undefined)
})

test('AcpContextScope isolates in-flight session/new updates from foreign sessions', () => {
  const contexts = new ContextMeasurements()
  const scope = new AcpContextScope(contexts)

  scope.beginNew()
  scope.trackUpdate('foreign', { sessionUpdate: 'usage_update', used: 200, size: 2_000 }, false)
  scope.trackUpdate(
    'foreign',
    { sessionUpdate: 'available_commands_update', availableCommands: [{ name: 'compact' }] },
    false
  )
  scope.trackUpdate(
    'owned',
    { sessionUpdate: 'available_commands_update', availableCommands: [{ name: 'compact' }] },
    false
  )
  // Even while session/new is in flight, unowned updates never leak into ContextMeasurements.
  assert.deepEqual(contexts.read('foreign'), {})
  assert.equal(contexts.compactionCommand('foreign'), 'unknown')

  scope.commitNew('owned', 'm1')
  scope.endNew()
  assert.equal(contexts.compactionCommand('owned'), 'supported')
  assert.equal(contexts.compactionCommand('foreign'), 'unknown')

  scope.clear()
  assert.equal(contexts.compactionCommand('owned'), 'unknown')
})

test('OpenCode negotiates versioned and advertised capabilities without injecting /compact as chat', async (context) => {
  // 1.19.6 handles /compact natively even when available_commands_update omits it.
  const verified = await openOpenCode(context, {
    version: 'v1.19.6',
    announceOnNew: ['review'],
    usageOnTurn: { used: 4_200, size: 200_000 }
  })
  await runTurn(verified.runtime, { threadId: verified.threadId, cwd: verified.cwd })
  const verifiedContext = await verified.runtime.readContext({
    threadId: verified.threadId,
    cwd: verified.cwd,
    model: 'model-a'
  })
  assert.deepEqual(verifiedContext, {
    maximum: measured(200_000),
    configured: unsupported,
    threshold: unsupported,
    used: measured(4_200),
    compaction: { automatic: 'supported', manual: 'supported', background: 'unknown' }
  })

  // Prerelease of a newer minor (1.20.0-rc.1) is >= 1.19.6; prerelease of 1.19.6 (1.19.6-rc.1) is not.
  const newerPre = await openOpenCode(context, { version: '1.20.0-rc.1', announceOnNew: [] })
  assert.equal(
    (await newerPre.runtime.readContext({ threadId: newerPre.threadId, cwd: newerPre.cwd }))
      .compaction.manual,
    'supported'
  )

  for (const version of ['1.19.6-rc.1', '1.19.5', null]) {
    const older = await openOpenCode(context, { version, announceOnNew: ['review'] })
    const reading = await older.runtime.readContext({
      threadId: older.threadId,
      cwd: older.cwd
    })
    assert.deepEqual(reading.compaction, {
      automatic: 'unknown',
      manual: 'unknown',
      background: 'unknown'
    })
    assert.deepEqual(
      await older.runtime.compactThread({ threadId: older.threadId, cwd: older.cwd }),
      { status: 'unsupported' }
    )
    assert.deepEqual(await loggedPrompts(older.promptLog), [])
  }

  // Older OpenCode that explicitly advertises compact in available_commands_update is supported.
  const advertisedOld = await openOpenCode(context, {
    version: '1.18.0',
    announceOnNew: ['compact']
  })
  assert.equal(
    (
      await advertisedOld.runtime.readContext({
        threadId: advertisedOld.threadId,
        cwd: advertisedOld.cwd
      })
    ).compaction.manual,
    'supported'
  )
  assert.deepEqual(
    await advertisedOld.runtime.compactThread({
      threadId: advertisedOld.threadId,
      cwd: advertisedOld.cwd
    }),
    { status: 'completed' }
  )
})

test('OpenCode respects workspace JSON/JSONC, user config, and session compaction.auto policies', async (context) => {
  const disabledInJsonc = await openOpenCode(
    context,
    { version: '1.19.6' },
    {
      opencodeJsonc: `{
        // Disable auto-compaction in workspace JSONC with comments and trailing commas.
        "compaction": { "auto": false, },
      }`
    }
  )
  assert.equal(
    (
      await disabledInJsonc.runtime.readContext({
        threadId: disabledInJsonc.threadId,
        cwd: disabledInJsonc.cwd
      })
    ).compaction.automatic,
    'unsupported'
  )

  // User-level XDG opencode config disables automatic compaction when workspace does not override it.
  const disabledInUserConfig = await openOpenCode(
    context,
    { version: '1.19.6' },
    { userOpencodeJson: { compaction: { auto: false } } }
  )
  assert.equal(
    (
      await disabledInUserConfig.runtime.readContext({
        threadId: disabledInUserConfig.threadId,
        cwd: disabledInUserConfig.cwd
      })
    ).compaction.automatic,
    'unsupported'
  )

  // OPENCODE_CONFIG_CONTENT takes precedence over opencode.json in the workspace.
  const reenabledInSession = await openOpenCode(
    context,
    { version: '1.19.6' },
    {
      opencodeJson: { compaction: { auto: false } },
      env: { OPENCODE_CONFIG_CONTENT: JSON.stringify({ compaction: { auto: true } }) }
    }
  )
  assert.equal(
    (
      await reenabledInSession.runtime.readContext({
        threadId: reenabledInSession.threadId,
        cwd: reenabledInSession.cwd
      })
    ).compaction.automatic,
    'supported'
  )
})

test('OpenCode tracks initial model, model switches, and invalidates stale readings on config_option_update', async (context) => {
  const session = await openOpenCode(
    context,
    {
      version: '1.19.6',
      initialModel: 'model-a',
      usageOnTurn: { used: 3_000, size: 100_000 },
      emitModelSwitchOnTurn: 'switch-now'
    },
    { model: 'model-a' }
  )
  await runTurn(session.runtime, { threadId: session.threadId, cwd: session.cwd }, 'first')
  assert.deepEqual(
    (
      await session.runtime.readContext({
        threadId: session.threadId,
        cwd: session.cwd,
        model: 'model-a'
      })
    ).used,
    measured(3_000)
  )

  // Re-opening an open thread with a different model and then back with model-a clears stale pendingModel.
  await session.runtime.openThread({
    threadId: session.threadId,
    cwd: session.cwd,
    sandbox: 'read-only',
    approvalPolicy: 'never',
    model: 'model-b'
  })
  await session.runtime.openThread({
    threadId: session.threadId,
    cwd: session.cwd,
    sandbox: 'read-only',
    approvalPolicy: 'never',
    model: 'model-a'
  })
  await runTurn(session.runtime, { threadId: session.threadId, cwd: session.cwd }, 'stay')
  assert.deepEqual(
    (
      await session.runtime.readContext({
        threadId: session.threadId,
        cwd: session.cwd,
        model: 'model-a'
      })
    ).used,
    measured(3_000)
  )

  // Unsolicited config_option_update switching to model-b invalidates model-a usage.
  await runTurn(session.runtime, { threadId: session.threadId, cwd: session.cwd }, 'switch-now')
  assert.deepEqual(
    (
      await session.runtime.readContext({
        threadId: session.threadId,
        cwd: session.cwd,
        model: 'model-a'
      })
    ).used,
    unknown
  )
  assert.deepEqual(
    (
      await session.runtime.readContext({
        threadId: session.threadId,
        cwd: session.cwd,
        model: 'model-b'
      })
    ).used,
    unknown
  )
})

test('OpenCode scopes context updates to Cubit-owned sessions and drops stale or post-close events', async (context) => {
  const session = await openOpenCode(context, {
    version: '1.19.6',
    emitForeignBeforeReply: true,
    emitLateForClosedOnNew: 's1',
    usageOnResume: { used: 7_700, size: 100_000 },
    usageOnTurn: { used: 1_500, size: 0 }
  })

  // Foreign session updates never populate context measurements.
  assert.deepEqual(
    (await session.runtime.readContext({ threadId: 'foreign-session', cwd: session.cwd })).used,
    unknown
  )

  // A usage_update with size: 0 leaves maximum unknown without inventing a limit.
  await runTurn(session.runtime, { threadId: session.threadId, cwd: session.cwd })
  const partial = await session.runtime.readContext({
    threadId: session.threadId,
    cwd: session.cwd,
    model: 'model-a'
  })
  assert.deepEqual(partial.used, measured(1_500))
  assert.deepEqual(partial.maximum, unknown)

  // Closing the thread and receiving a late usage_update while another thread opens does not resurrect stale measurements.
  await session.runtime.closeThread(session.threadId)
  await session.runtime.openThread({
    cwd: session.cwd,
    sandbox: 'read-only',
    approvalPolicy: 'never'
  })
  assert.deepEqual(
    (await session.runtime.readContext({ threadId: session.threadId, cwd: session.cwd })).used,
    unknown
  )

  // Resuming the session ignores replayed usage_update until a new Turn runs.
  await session.runtime.openThread({
    threadId: session.threadId,
    cwd: session.cwd,
    sandbox: 'read-only',
    approvalPolicy: 'never'
  })
  assert.deepEqual(
    (await session.runtime.readContext({ threadId: session.threadId, cwd: session.cwd })).used,
    unknown
  )
})

async function openAntigravity(
  context: TestContext,
  config: Partial<AcpContractConfig>,
  options: { env?: NodeJS.ProcessEnv; model?: string; openThread?: boolean } = {}
): Promise<{
  runtime: AntigravityProcess
  cwd: string
  threadId: string
  promptLog: string
}> {
  const cwd = await mkdtemp(join(tmpdir(), 'cubit-agy-ctx-'))
  const promptLog = join(cwd, 'prompts.jsonl')
  const runtime = new AntigravityProcess({
    executable: process.execPath,
    args: [acpFixtureScript],
    env: {
      ...process.env,
      ...options.env,
      ACP_CONTRACT_CONFIG: JSON.stringify({
        version: 'agy_acp_server_1.6.4',
        turnUsageMeta: true,
        ...config,
        promptLogPath: promptLog
      })
    },
    homeDirectory: null
  })
  context.after(async () => {
    await runtime.stop()
    await rm(cwd, { recursive: true, force: true })
  })
  if (options.openThread === false) return { runtime, cwd, threadId: '', promptLog }
  const { id: threadId } = await runtime.openThread({
    cwd,
    sandbox: 'read-only',
    approvalPolicy: 'never',
    model: options.model
  })
  return { runtime, cwd, threadId, promptLog }
}

test('Antigravity negotiates manual compaction from available_commands_update and handles revocation', async (context) => {
  // Without compact in available_commands_update, manual compaction is explicitly unsupported.
  const withoutCompact = await openAntigravity(context, {
    announceOnNew: ['usage']
  })
  assert.deepEqual(
    (
      await withoutCompact.runtime.readContext({
        threadId: withoutCompact.threadId,
        cwd: withoutCompact.cwd
      })
    ).compaction,
    { automatic: 'supported', manual: 'unsupported', background: 'unknown' }
  )
  assert.deepEqual(
    await withoutCompact.runtime.compactThread({
      threadId: withoutCompact.threadId,
      cwd: withoutCompact.cwd
    }),
    { status: 'unsupported' }
  )
  assert.deepEqual(await loggedPrompts(withoutCompact.promptLog), [])

  // With compact advertised, manual compaction runs and revokes cleanly if a later update drops it.
  const revocable = await openAntigravity(context, {
    announceOnNew: ['compact', 'usage'],
    revokeCommandsAfterTurn: true,
    usageOnTurn: { used: 12_000, size: 1_000_000 }
  })
  const updates = recordCompactions(revocable.runtime)
  assert.equal(
    (
      await revocable.runtime.readContext({
        threadId: revocable.threadId,
        cwd: revocable.cwd
      })
    ).compaction.manual,
    'supported'
  )
  assert.deepEqual(
    await revocable.runtime.compactThread({
      threadId: revocable.threadId,
      cwd: revocable.cwd
    }),
    { status: 'completed' }
  )
  assert.deepEqual(
    updates.map(({ trigger, status }) => [trigger, status]),
    [
      ['manual', 'started'],
      ['manual', 'completed']
    ]
  )
  // The compaction turn triggered revokeCommandsAfterTurn; manual compaction is now unsupported.
  assert.equal(
    (
      await revocable.runtime.readContext({
        threadId: revocable.threadId,
        cwd: revocable.cwd
      })
    ).compaction.manual,
    'unsupported'
  )
  assert.deepEqual(
    await revocable.runtime.compactThread({
      threadId: revocable.threadId,
      cwd: revocable.cwd
    }),
    { status: 'unsupported' }
  )
  assert.equal((await loggedPrompts(revocable.promptLog)).length, 1)
})

test('Antigravity reports unknown automatic compaction when version is absent and resolves AGY_CLI_AUTO_COMPACT_OVERRIDE honestly', async (context) => {
  const unversioned = await openAntigravity(
    context,
    { version: null, usageOnTurn: { used: 10_000, size: 1_000_000 } },
    { env: { AGY_CLI_AUTO_COMPACT_OVERRIDE: '80%' } }
  )
  await runTurn(unversioned.runtime, { threadId: unversioned.threadId, cwd: unversioned.cwd })
  const unversionedReading = await unversioned.runtime.readContext({
    threadId: unversioned.threadId,
    cwd: unversioned.cwd
  })
  assert.deepEqual(unversionedReading.compaction, {
    automatic: 'unknown',
    manual: 'unknown',
    background: 'unknown'
  })
  // Even with an override env var, threshold stays unknown when automatic compaction is unknown.
  assert.deepEqual(unversionedReading.threshold, unknown)

  // Percentage override stays unknown until the session reports its context window.
  const percent = await openAntigravity(
    context,
    { usageOnTurn: { used: 10_000, size: 1_000_000 } },
    { env: { AGY_CLI_AUTO_COMPACT_OVERRIDE: '80%' } }
  )
  assert.deepEqual(
    (await percent.runtime.readContext({ threadId: percent.threadId, cwd: percent.cwd })).threshold,
    unknown
  )
  await runTurn(percent.runtime, { threadId: percent.threadId, cwd: percent.cwd })
  assert.deepEqual(
    (await percent.runtime.readContext({ threadId: percent.threadId, cwd: percent.cwd })).threshold,
    measured(800_000, 'estimated')
  )

  // Absolute shorthand override is clamped to the active model's window.
  const clamped = await openAntigravity(
    context,
    { usageOnTurn: { used: 10_000, size: 200_000 } },
    { env: { AGY_CLI_AUTO_COMPACT_OVERRIDE: '0.5M' } }
  )
  await runTurn(clamped.runtime, { threadId: clamped.threadId, cwd: clamped.cwd })
  assert.deepEqual(
    (await clamped.runtime.readContext({ threadId: clamped.threadId, cwd: clamped.cwd })).threshold,
    measured(200_000, 'estimated')
  )

  // Invalid override reports unknown rather than inventing a threshold.
  const invalid = await openAntigravity(
    context,
    { usageOnTurn: { used: 10_000, size: 200_000 } },
    { env: { AGY_CLI_AUTO_COMPACT_OVERRIDE: '150%' } }
  )
  await runTurn(invalid.runtime, { threadId: invalid.threadId, cwd: invalid.cwd })
  assert.deepEqual(
    (await invalid.runtime.readContext({ threadId: invalid.threadId, cwd: invalid.cwd })).threshold,
    unknown
  )
})

test('Antigravity isolates probe sessions, drops foreign or post-close updates, invalidates on config_option_update, and fails on refusal', async (context) => {
  // Probe session announcements must never leak into ContextMeasurements.
  const probed = await openAntigravity(
    context,
    {
      announceOnNew: ['compact'],
      announceOnResume: ['usage'],
      emitForeignBeforeReply: true,
      emitLateAfterClose: true,
      usageOnResume: { used: 9_000, size: 500_000 },
      usageOnTurn: { used: 4_000, size: 500_000 },
      emitModelSwitchOnTurn: 'switch-now',
      useLoadFallback: true
    },
    { openThread: false }
  )
  await probed.runtime.probe(new AbortController().signal)
  assert.equal(
    (await probed.runtime.readContext({ threadId: 's1', cwd: probed.cwd })).compaction.manual,
    'unknown'
  )

  const { id: threadId } = await probed.runtime.openThread({
    cwd: probed.cwd,
    sandbox: 'read-only',
    approvalPolicy: 'never'
  })
  assert.deepEqual(
    (await probed.runtime.readContext({ threadId: 'foreign-session', cwd: probed.cwd })).used,
    unknown
  )
  await runTurn(probed.runtime, { threadId, cwd: probed.cwd }, 'first')
  assert.deepEqual(
    (await probed.runtime.readContext({ threadId, cwd: probed.cwd, model: 'model-a' })).used,
    measured(4_000)
  )

  // Unsolicited config_option_update switching models drops stale model-a usage.
  await runTurn(probed.runtime, { threadId, cwd: probed.cwd }, 'switch-now')
  assert.deepEqual(
    (await probed.runtime.readContext({ threadId, cwd: probed.cwd, model: 'model-a' })).used,
    unknown
  )
  assert.deepEqual(
    (await probed.runtime.readContext({ threadId, cwd: probed.cwd, model: 'model-b' })).used,
    unknown
  )

  // Closing the thread drops readings even if the server emits a late usage_update.
  await probed.runtime.closeThread(threadId)
  await new Promise((resolve) => setTimeout(resolve, 100))
  assert.deepEqual((await probed.runtime.readContext({ threadId, cwd: probed.cwd })).used, unknown)

  // Resuming via session/load fallback drops replayed history usage and honors fresh commands.
  await probed.runtime.openThread({
    threadId,
    cwd: probed.cwd,
    sandbox: 'read-only',
    approvalPolicy: 'never'
  })
  const resumed = await probed.runtime.readContext({ threadId, cwd: probed.cwd })
  assert.deepEqual(resumed.used, unknown)
  assert.equal(resumed.compaction.manual, 'unsupported')

  // A refusal stopReason fails manual compaction rather than reporting completed.
  const refused = await openAntigravity(context, {
    announceOnNew: ['compact'],
    refusePrompt: true
  })
  assert.equal(
    (await refused.runtime.compactThread({ threadId: refused.threadId, cwd: refused.cwd })).status,
    'failed'
  )
})

test('OpenCode and Antigravity preserve prior model readings when a model switch fails and invalidate on successful switch', async (context) => {
  // OpenCode: successful model switch invalidates model-a and attributes new readings to model-b.
  const ocSwitch = await openOpenCode(context, {
    version: '1.19.6',
    initialModel: 'model-a',
    usageOnTurn: { used: 3_500, size: 128_000 }
  })
  await runTurn(ocSwitch.runtime, { threadId: ocSwitch.threadId, cwd: ocSwitch.cwd })
  assert.deepEqual(
    (
      await ocSwitch.runtime.readContext({
        threadId: ocSwitch.threadId,
        cwd: ocSwitch.cwd,
        model: 'model-a'
      })
    ).used,
    measured(3_500)
  )
  await runTurn(ocSwitch.runtime, {
    threadId: ocSwitch.threadId,
    cwd: ocSwitch.cwd,
    model: 'model-b'
  })
  assert.deepEqual(
    (
      await ocSwitch.runtime.readContext({
        threadId: ocSwitch.threadId,
        cwd: ocSwitch.cwd,
        model: 'model-a'
      })
    ).used,
    unknown
  )
  assert.deepEqual(
    (
      await ocSwitch.runtime.readContext({
        threadId: ocSwitch.threadId,
        cwd: ocSwitch.cwd,
        model: 'model-b'
      })
    ).used,
    measured(3_500)
  )

  // OpenCode: failed session/set_model keeps model-a measurements intact.
  const ocFailedSwitch = await openOpenCode(context, {
    version: '1.19.6',
    initialModel: 'model-a',
    failModelSwitch: true,
    usageOnTurn: { used: 2_500, size: 128_000 }
  })
  await runTurn(ocFailedSwitch.runtime, {
    threadId: ocFailedSwitch.threadId,
    cwd: ocFailedSwitch.cwd
  })
  await assert.rejects(
    ocFailedSwitch.runtime.startTurn({
      threadId: ocFailedSwitch.threadId,
      cwd: ocFailedSwitch.cwd,
      model: 'model-b',
      input: [{ type: 'text', text: 'Switch' }]
    })
  )
  assert.deepEqual(
    (
      await ocFailedSwitch.runtime.readContext({
        threadId: ocFailedSwitch.threadId,
        cwd: ocFailedSwitch.cwd,
        model: 'model-a'
      })
    ).used,
    measured(2_500)
  )

  // Antigravity: failed session/set_config_option keeps model-a measurements intact.
  const agyFailedSwitch = await openAntigravity(context, {
    initialModel: 'model-a',
    failModelSwitch: true,
    usageOnTurn: { used: 6_000, size: 1_000_000 }
  })
  await runTurn(agyFailedSwitch.runtime, {
    threadId: agyFailedSwitch.threadId,
    cwd: agyFailedSwitch.cwd
  })
  await runTurn(agyFailedSwitch.runtime, {
    threadId: agyFailedSwitch.threadId,
    cwd: agyFailedSwitch.cwd,
    model: 'model-b'
  })
  assert.deepEqual(
    (
      await agyFailedSwitch.runtime.readContext({
        threadId: agyFailedSwitch.threadId,
        cwd: agyFailedSwitch.cwd,
        model: 'model-a'
      })
    ).used,
    measured(6_000)
  )
  assert.deepEqual(
    (
      await agyFailedSwitch.runtime.readContext({
        threadId: agyFailedSwitch.threadId,
        cwd: agyFailedSwitch.cwd,
        model: 'model-b'
      })
    ).used,
    unknown
  )
})

test('ACP runtimes clear stale context readings when the underlying process exits or after manual compaction', async (context) => {
  // Missing support on Antigravity (no commands and no usage): never injects /compact as chat.
  const missingAgy = await openAntigravity(context, {})
  assert.deepEqual(
    await missingAgy.runtime.readContext({
      threadId: missingAgy.threadId,
      cwd: missingAgy.cwd
    }),
    {
      maximum: unknown,
      configured: unsupported,
      threshold: unsupported,
      used: unknown,
      compaction: { automatic: 'supported', manual: 'unknown', background: 'unknown' }
    }
  )
  assert.deepEqual(
    await missingAgy.runtime.compactThread({
      threadId: missingAgy.threadId,
      cwd: missingAgy.cwd
    }),
    { status: 'unsupported' }
  )
  assert.deepEqual(await loggedPrompts(missingAgy.promptLog), [])

  // Antigravity manual compaction invalidates the usage reported during the summary prompt.
  const agyCompact = await openAntigravity(context, {
    announceOnNew: ['compact'],
    usageOnTurn: { used: 45_000, size: 1_000_000 }
  })
  await runTurn(agyCompact.runtime, { threadId: agyCompact.threadId, cwd: agyCompact.cwd })
  assert.deepEqual(
    (
      await agyCompact.runtime.readContext({
        threadId: agyCompact.threadId,
        cwd: agyCompact.cwd
      })
    ).used,
    measured(45_000)
  )
  assert.deepEqual(
    await agyCompact.runtime.compactThread({
      threadId: agyCompact.threadId,
      cwd: agyCompact.cwd
    }),
    { status: 'completed' }
  )
  assert.deepEqual(
    (
      await agyCompact.runtime.readContext({
        threadId: agyCompact.threadId,
        cwd: agyCompact.cwd
      })
    ).used,
    unknown
  )

  // Process exit clears stale OpenCode and Antigravity context measurements and versions.
  const exitingOc = await openOpenCode(context, {
    version: '1.19.6',
    exitOnPrompt: true,
    announceOnNew: ['compact']
  })
  await runTurn(exitingOc.runtime, { threadId: exitingOc.threadId, cwd: exitingOc.cwd })
  assert.deepEqual(
    await exitingOc.runtime.readContext({ threadId: exitingOc.threadId, cwd: exitingOc.cwd }),
    {
      maximum: unknown,
      configured: unsupported,
      threshold: unsupported,
      used: unknown,
      compaction: { automatic: 'unknown', manual: 'unknown', background: 'unknown' }
    }
  )

  const exitingAgy = await openAntigravity(context, {
    exitOnPrompt: true,
    announceOnNew: ['compact']
  })
  await runTurn(exitingAgy.runtime, { threadId: exitingAgy.threadId, cwd: exitingAgy.cwd })
  assert.deepEqual(
    await exitingAgy.runtime.readContext({ threadId: exitingAgy.threadId, cwd: exitingAgy.cwd }),
    {
      maximum: unknown,
      configured: unsupported,
      threshold: unsupported,
      used: unknown,
      compaction: { automatic: 'unknown', manual: 'unknown', background: 'unknown' }
    }
  )
})

test('provider environments forward Antigravity threshold and OpenCode config pointers without exposing unrelated secrets', () => {
  const saved = {
    AGY_CLI_AUTO_COMPACT_OVERRIDE: process.env.AGY_CLI_AUTO_COMPACT_OVERRIDE,
    OPENCODE_CONFIG: process.env.OPENCODE_CONFIG,
    OPENCODE_CONFIG_DIR: process.env.OPENCODE_CONFIG_DIR,
    OPENAI_API_KEY: process.env.OPENAI_API_KEY
  }
  try {
    process.env.AGY_CLI_AUTO_COMPACT_OVERRIDE = '80%'
    process.env.OPENCODE_CONFIG = '/tmp/opencode.json'
    process.env.OPENCODE_CONFIG_DIR = '/tmp/opencode-dir'
    process.env.OPENAI_API_KEY = 'secret-key'

    const agyEnv = antigravityEnvironment(null)
    assert.equal(agyEnv.AGY_CLI_AUTO_COMPACT_OVERRIDE, '80%')
    assert.equal('OPENAI_API_KEY' in agyEnv, false)

    const ocEnv = openCodeEnvironment()
    assert.equal(ocEnv.OPENCODE_CONFIG, '/tmp/opencode.json')
    assert.equal(ocEnv.OPENCODE_CONFIG_DIR, '/tmp/opencode-dir')
    assert.equal('OPENAI_API_KEY' in ocEnv, false)
  } finally {
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
  }
})
