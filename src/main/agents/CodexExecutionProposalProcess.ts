import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { providerEnvironment } from '../providers/discovery.ts'
import { OwnedProcess } from '../providers/OwnedProcess.ts'
import { initializeSchema } from '../providers/protocol.ts'

export interface LocalModelMetadata {
  contextWindow: number
}

interface CodexExecutionProposalProcess {
  close: () => Promise<void>
  process: OwnedProcess
}

const baseInstructions = `You are a read-only repository analyst.
Use the shell tool through API tool calls. Never write a tool call as prose or JSON in a message.
Run commands from the supplied working directory. Use git ls-files to list tracked files, rg to search, and the current shell's native read-only command to read files, such as cat on POSIX or Get-Content on PowerShell.
Never modify files. Follow the developer instructions for the current task.`

export async function startCodexExecutionProposalProcess(
  executable: string,
  model: string,
  metadata: LocalModelMetadata,
  signal: AbortSignal
): Promise<CodexExecutionProposalProcess> {
  const home = await mkdtemp(join(tmpdir(), 'ai-agile-proposal-'))
  const catalog = join(home, 'models.json')
  await writeFile(
    catalog,
    JSON.stringify({
      models: [
        {
          base_instructions: baseInstructions,
          context_window: metadata.contextWindow,
          default_verbosity: 'low',
          display_name: model,
          experimental_supported_tools: [],
          include_apps_usage_instructions: false,
          include_plugin_usage_instructions: false,
          include_skills_usage_instructions: false,
          input_modalities: ['text'],
          node_repl_disabled: true,
          priority: 0,
          shell_type: 'default',
          slug: model,
          support_verbosity: false,
          supported_in_api: true,
          supported_reasoning_levels: [],
          supports_parallel_tool_calls: false,
          supports_reasoning_summaries: false,
          truncation_policy: { limit: 10_000, mode: 'bytes' },
          visibility: 'list'
        }
      ]
    })
  )
  const child = new OwnedProcess(
    executable,
    [
      'app-server',
      '--listen',
      'stdio://',
      '-c',
      `model_catalog_json=${JSON.stringify(catalog)}`,
      '-c',
      'agents.enabled=false',
      '-c',
      'allow_login_shell=false',
      '-c',
      'features.apps=false',
      '-c',
      'features.multi_agent=false',
      '-c',
      'features.remote_plugin=false',
      '-c',
      'features.shell_tool=true',
      '-c',
      'features.skill_mcp_dependency_install=false',
      '-c',
      'features.unified_exec=false',
      '-c',
      'features.view_image=false',
      '-c',
      'tools.experimental_request_user_input.enabled=false',
      '-c',
      'tools.view_image=false',
      '-c',
      'web_search="disabled"'
    ],
    {
      ...providerEnvironment(),
      CODEX_HOME: home,
      GIT_CONFIG_COUNT: '1',
      GIT_CONFIG_KEY_0: 'safe.directory',
      GIT_CONFIG_VALUE_0: '*'
    },
    tmpdir(),
    true,
    () => {}
  )
  try {
    await child.request(
      'initialize',
      {
        clientInfo: { name: 'ai_agile', title: 'AI Agile', version: '1.0.0' },
        capabilities: { experimentalApi: true, requestAttestation: false }
      },
      initializeSchema,
      15_000,
      signal
    )
    child.initialized()
    return {
      process: child,
      close: async () => {
        await child.stop()
        await rm(home, { recursive: true, force: true })
      }
    }
  } catch (error) {
    await child.stop()
    await rm(home, { recursive: true, force: true })
    throw error
  }
}
