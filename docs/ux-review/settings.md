# Settings, model selection, usage and updates

[Flow map](README.md) · [settings](evidence/settings.md) · [modelTargets](evidence/modelTargets.md) · [sidebar](evidence/sidebar.md) · [diagnostics](evidence/diagnostics.md)

Use the [preference schema](../../src/shared/settings.ts), [field labels](../../src/renderer/src/components/settings/preferenceFields.ts), [provider guide](../provider-settings.md) and [recommendation matrix](../settings.md#recommended-models). Values here describe this checkout, not a particular installation or third-party service guarantee.

## SET-01 Find a setting

**Today** — Sidebar gear, File or Ctrl/Cmd+comma opens Settings. View → Appearance Settings calls the same opener and does not select Appearance explicitly. Diagnostics has its own directed entry. General, Appearance, Agents and Terminal group preferences. Providers, Updates, Integrations, JSON and Diagnostics have dedicated surfaces. Search renders matches across settings and provider controls. [Trace](evidence/settings.md#settingsdialogtsx)

**Possible problem** — Search results can obscure which section owns a setting and where to save it.

**Option** — Route Appearance directly to its tab. Include section breadcrumbs, matched setting keys and a jump to the full group. Preserve query and scroll when returning.

**Related Inbox decision** — Provide controls for automatic daily briefing opening, notification categories and optional OS alerts. Include a connected-account overview. See [Inbox](navigation.md#nav-08-inbox-and-account).

**Your decision** —

**Related decision** — Expose empty-panel behavior and default contextual tools under Appearance. Apply tool defaults to new views. See [NAV-15](navigation.md#nav-15-panels-and-focus).

**Keyboard decision** — Open Keyboard Shortcuts from Preferences, the palette or Ctrl+K then Ctrl+S on Windows. Search, record, compare conflicts and reset bindings. See [NAV-16](navigation.md#nav-16-shortcut-conflicts).

**Related capture decision** — Under Ideas, expose title generation and the optional active-Project default for global capture. See [IDEA-01](ideas.md#idea-01-capture).

## SET-02 Save or reset a preference

**Today** — Preference controls use a draft. Reset to default changes a field. Save requires valid changed values and locks while saving. The unsaved-settings dialog offers cancellation, closing or saving. Provider configurations and JSON have independent save paths. [Trace](../../src/renderer/src/components/settings/usePreferenceDraft.ts)

**Possible problem** — A user can assume one Save commits every open draft.

**Option** — Show pending counts per section and name the affected settings on close. Test a valid preference, a provider edit and an invalid JSON draft together.

**Your decision** —

## SET-03 General and Git

**Today** — Default repository location seeds new repository parents. Fuzzy search, grouped conversations and Work Item rich controls default on. Sidebar space starts at 50% and accepts 15–85%. Automatic task-branch publication and removal of agent credits default on. PR target defaults to Project default, with source branch as an alternative. [Trace](../../src/renderer/src/components/settings/preferenceFields.ts)

**Possible problem** — Routine display preferences and authorization to publish carry very different consequences.

**Option** — Separate publishing permissions from display choices. Show the effective target and credit policy in [GitHub previews](github.md) and which preferences sidebar controls modify.

**Approved for global Search** — The global Search toggle and Settings share one persisted fuzzy preference. [NAV-07e](navigation.md#nav-07e-remember-the-toggle)

**Your decision** —

## SET-04 Type and scale

**Today** — Interface and code start with JetBrains Mono, chat with Inter. The font control supports bundled choices, discovered system fonts and custom fallback strings. UI size accepts 10–24 px, initially 16. Zoom accepts 0.75–2, initially 1. Font discovery can fail independently. [Trace](evidence/settings.md#fontpreferencetsx)

**Possible problem** — Zoom and font size compound. Changing both can hide the buttons required to undo them.

**Option** — Preview a board card, composer and code sample with a one-click restore. Check largest settings at narrow window widths and with local font access denied.

**Your decision** —

## SET-05 Terminal appearance

**Today** — Terminal font defaults to monospace, size 15 within 8–32, blinking on, scrollback 1,000 within 0–100,000. Changes can apply to current terminals without restarting shells. [Trace](../../src/renderer/src/models/terminalOptions.ts)

**Possible problem** — Setting scrollback to zero or greatly increasing it has consequences beyond appearance.

**Option** — Explain retention in lines and show a live sample. Warn before reducing retained history and verify existing sessions remain connected.

**Your decision** —

**Related decision** — Expose Session switching under Terminal with Follow active workspace, Follow active Project and Keep selected terminal. See [NAV-15](navigation.md#nav-15-panels-and-focus).

**Keyboard decision** — Expose shell routing, command exceptions and chord handling alongside terminal preferences. See [NAV-16](navigation.md#nav-16-shortcut-conflicts).

## SET-06 Model defaults

**Today** — Agents separates estimation, planning, implementation, review, commit message, PR summary and four Idea steps for discussion, discovery, specification and breakdown. Default Conversation provider starts at Codex. Provider cards also have model and effort defaults. Existing Conversations retain selected targets. [Trace](evidence/modelTargets.md#modeltargetselecttsx)

**Possible problem** — It is hard to tell whether a provider default, stage default or earlier explicit choice wins.

**Option** — At each launch show the resolved runtime, model, effort and source of the selection. Let users change this attempt without rewriting future defaults.

**Your decision** —

**Discussion decision** — Allow per-discussion harness and model selection. Show the research target before sending and surface unavailable providers without silently switching. See [IDEA-03](ideas.md#idea-03-discuss).

**Related compaction decision** — [IDEA-04](ideas.md#idea-04-evidence-budget) applies across [agent workflows](execution.md#automatic-compaction-across-workflows). Later, expose Settings → Agents → Context & Compaction with automatic mode on by default and per-provider overrides. Explain native behavior that cannot be disabled. In manual mode warn before capacity runs out and offer Compact now or Continue in new chat. Keep subscription usage separate.

## SET-07 Recommendations

**Today** — Codex account plan and Claude plan tier inform recommendations. With both, Claude takes heavy and Idea work and Codex takes review and lighter steps. An automatic preview fills unset steps. Apply or dismissal records the recommendation key. Manual Use recommended models updates the draft for later saving. [Trace](evidence/settings.md#modelrecommendationprompttsx)

**Possible problem** — Closing can suppress the prompt until accounts or plans change. Automatic Apply and manual Apply have different persistence.

**Option** — Preview before and after per step, distinguish saved from staged changes and explain why a suggestion was made. Make reopening obvious.

**Your decision** —

## SET-08 JSON and external edits

**Today** — The JSON editor and Open Settings JSON use the same local file. Missing fields take defaults. Unknown keys, comments or invalid values fail validation. A changed baseline blocks saving. Reload replaces the draft. Invalid startup data falls back to defaults without overwriting the file. Valid changes propagate across windows. [Trace](evidence/settings.md#settingsjsontsx)

**Possible problem** — Reload can erase unsaved fixes. Defaults on startup can look like data loss.

**Option** — Offer Copy draft and compare before reload. Identify the invalid key and show which last-known values are in use. Provide a persistent repair link.

**Your decision** —

**Keyboard decision** — Give keybindings.json a dedicated editor sharing its overrides with Keyboard Shortcuts. Keep shortcut rules separate from general settings JSON. See [NAV-16](navigation.md#nav-16-shortcut-conflicts).

## SET-09 Erase installation data

**Today** — Reset all saved data prompts Delete data and restart. It stops active Conversations and terminals and clears local Projects, Work Items, Conversations, attachments, settings, credentials and layouts. The confirmation says repositories and worktrees remain. [Trace](evidence/settings.md#settingscontenttsx)

**Possible problem** — A destructive installation reset can be confused with restoring preference defaults. Remaining worktrees can become difficult to associate with deleted work.

**Option** — Separate this action from ordinary resets. Offer a preflight inventory of affected records and preserved paths plus an export before confirmation.

**Your decision** —

## PROV-01 Locate a runtime

**Today** — Expand Connection settings, check Enabled (on by default), enter an executable path or choose a file. Blank permits discovery through PATH and known locations. Codex, Claude Code and Antigravity allow a home override. Discover resolves an installation. Save settings applies a card draft. Reset sends default configuration. [Trace](evidence/settings.md#providersettingstsx)

**Possible problem** — A found path can coexist with old unavailable health. A home override can change account and skills. Picker actions and typed drafts can diverge.

**Option** — Show the effective path, home and account with separate Found, Signed in and Ready states. Test changing a typed path then choosing a file before saving.

**Your decision** —

## PROV-02 Refresh and process ownership

**Today** — Startup, explicit Refresh status and models, Start / connect and a Turn needing readiness can trigger inspection. A recent successful check can be reused for 15 minutes when the process and requested target remain valid. Stop controls the managed process. Connection edits can stop it and are constrained by active work. [Trace](../../src/main/providers/ProviderManager.ts)

**Possible problem** — A refresh can start a process. Stopping a provider differs from stopping a Turn. An active Run may reject configuration changes.

**Option** — Show the live process and affected Conversations before Stop or reconfiguration. Offer a direct link to blocking work and retry the saved draft after it ends.

**Your decision** —

## PROV-03 Codex and ChatGPT

**Today** — Cubit talks to the local Codex app-server. The [process](../../src/main/providers/codex/CodexProcess.ts) reads account information, while [model/list](../../src/main/providers/codex/codexModels.ts) pages through the catalog, orders the default first and maps effort and input support. The card can import a key file with OS encryption or clear it to use the normal login. Key import requires secure storage. [Trace](../../src/main/providers/codex/CodexProcess.ts)

**Possible problem** — Users may expect a ChatGPT conversation import or assume the saved key uses subscription allowance.

**Option** — Name the active credential mode and provider home without revealing secrets. Explain that account, catalog and allowance are separate requests. Recheck all three after switching.

**Your decision** —

## PROV-04 Claude Code

**Today** — The [provider](../../src/main/providers/claudeCode/ClaudeCodeProvider.ts) inspects CLI authentication with auth status --json. Authenticated users get Cubit’s [alias catalog](../../src/main/providers/claudeCode/ClaudeCodeProcess.ts) including Fable, Opus, Sonnet and Haiku. Sign-in recovery points to claude auth login. The runtime has its own supported tool set. [Trace](../../src/main/providers/claudeCode/ClaudeCodeProvider.ts)

**Possible problem** — A visible alias can look like a model independently verified for this account. CLI login and a saved home may refer to different configurations.

**Option** — Distinguish configured aliases from recently successful targets. Show the exact CLI home for sign-in and surface unsupported tool restrictions before execution.

**Your decision** —

## PROV-05 Antigravity

**Today** — The [adapter](../../src/main/providers/antigravity/) connects with agy acp, initializes and authenticates using the environment and derives models from session setup. Authentication prompts or sign-in errors can prevent a catalog. Account limits use a separate CLI command. [Trace](../../src/main/providers/antigravity/AntigravityProvider.ts)

**Possible problem** — An empty catalog can be mistaken for exhausted quota. A working session does not guarantee usage support.

**Option** — Show transport, authentication, session catalog and usage as separate checks. Guide a signed-out user back to the same installation.

**Your decision** —

## PROV-06 OpenCode and local models

**Today** — The [OpenCode adapter](../../src/main/providers/openCode/) lists models exposed by the CLI. Local endpoints must be configured there. A nonempty catalog drives readiness. Empty results direct users to OpenCode login and refresh. The adapter does not provide equivalent subscription limits. [Trace](../../src/main/providers/openCode/OpenCodeProvider.ts)

**Possible problem** — An installed local model server may be invisible here. Cost and quota are different measurements.

**Option** — Show the catalog source and last refresh. Distinguish no configured endpoint, no usable models and unavailable limits. Keep unsupported effort choices out of the picker.

**Your decision** —

## PROV-07 Model picker

**Today** — Open Model Target, search, expand or collapse provider groups and select a row. Provider collapse choices persist. A check identifies the chosen model. Effort choices depend on the target. Saved values can remain unverified until refresh. Disabled or missing providers narrow choices. [Trace](evidence/modelTargets.md#modelpickertsx)

**Possible problem** — A filter can hide the current model or make the whole catalog look empty.

**Option** — Retain a selected-target summary above filtered results. Offer Clear filters, Refresh catalog and Connect provider as distinct empty-state actions.

**Your decision** —

## USE-01 Opening Usage

**Today** — The sidebar Usage button toggles a scrollable popover. Opening and manual refresh issue a usage request. The manager checks providers concurrently with a 20-second signal, skipping busy, unhealthy, disabled or recently read providers. A read within 15 seconds can be reused. Runtime updates can also refresh values. [Trace](evidence/settings.md#usagepaneltsx)

**Possible problem** — A spinner can finish without a new reading. Providers can show values from different moments.

**Option** — Show per-provider successful read time, request state and reason for skipping. Label cached responses even after manual refresh.

**Related Inbox decision** — Keep on-demand Usage available. The [Daily briefing](navigation.md#nav-08u--daily-briefing) adds yesterday, today and historical trends across providers.

**Your decision** —

## USE-02 Codex limits

**Today** — Codex requests account/rateLimits/read. [Allowance handling](../../src/main/providers/providerAllowances.ts) also merges compatible runtime notifications and stamps their arrival. Named groups take precedence over a single rateLimits pair for display. [Trace](../../src/main/providers/providerAllowances.ts)

**Possible problem** — Several groups can look like additive pools. A busy session can update one group while other values remain older.

**Option** — Keep account and limit-group labels visible. Mark the source as live update or explicit read and avoid summing independent windows.

**Your decision** —

## USE-03 Claude limits

**Today** — [Claude usage](../../src/main/providers/claudeCode/claudeCodeUsage.ts) sends get_usage as a stream-JSON control request without starting a Turn. Utilization is already a percentage. Five-hour, weekly, model-specific and optional extra spend groups can appear. Live events can update values. An account without subscription limits can return no windows. [Trace](../../src/main/providers/claudeCode/claudeCodeUsage.ts)

**Possible problem** — Extra usage represents spend and can be mistaken for included messages. Missing limits may look like zero remaining.

**Option** — Separate spend from time windows and distinguish unsupported account, read failure and reported zero. Explain that querying usage creates no Conversation Turn.

**Your decision** —

## USE-04 Antigravity limits

**Today** — [agy usage --json](../../src/main/providers/antigravity/antigravityUsage.ts) yields grouped buckets. The parser converts remaining fraction to used percentage, clamps it and parses resets. It recognizes 5h and weekly. Unsupported command and sign-in messages may both yield no allowance. [Trace](../../src/main/providers/antigravity/antigravityUsage.ts)

**Possible problem** — A generic no-limits message can conceal an outdated CLI or expired login.

**Option** — Preserve the reason through the adapter so the card can offer Update, Sign in or No quota reported as appropriate.

**Your decision** —

## USE-05 Read the bar

**Today** — [Window naming](../../src/renderer/src/components/settings/usageWindows.ts) maps durations to 5h, weekly, monthly or other units. Missing duration falls back by primary or secondary position. Bars show clamped 100 minus used, hover gives both percentages and resets use local time. A failed read can preserve earlier data. [Trace](evidence/settings.md#usagelimittsx)

**Possible problem** — An inferred duration can appear factual. An old full bar can be more misleading than no bar.

**Option** — Label inferred windows, show time zone and relative reset, and visibly mark stale retained values. Test 0%, 100%, unknown duration, missing reset and offline refresh.

**Related Inbox decision** — Use the same limit labels and remaining percentages in the [Daily briefing](navigation.md#nav-08u--daily-briefing). Mark stale data, history gaps and resets before comparing periods.

**Your decision** —

## UPD-01 Cubit itself

**Today** — Packaged [app updates](../../src/main/updates/AppUpdater.ts) check on startup and every four hours. Manual checks require idle or error. Available releases download in the background. Install becomes available once downloaded and uses graceful shutdown and relaunch. Unpackaged builds disable updating. [Trace](../../src/main/updates/AppUpdater.ts)

**Possible problem** — A downloaded update can look installed. A restart can interrupt long work.

**Option** — Show current and downloaded versions, pending work and Install after work finishes. Keep a retry route for check and download failures.

**Your decision** —

## UPD-02 Coding CLIs

**Today** — Provider cards and Updates share update actions. Startup, periodic 12-hour checks and provider refresh can discover releases. Installation method determines the command. Update all dispatches eligible outdated providers concurrently. OpenCode is outside the documented managed set. [Trace](evidence/settings.md#updatescontenttsx)

**Possible problem** — Updating an external CLI can affect tools outside Cubit. A partial batch can leave versions inconsistent.

**Option** — Preview installation path, old and new version and command. Display progress and retry per provider. Recheck catalog and auth after each successful update.

**Your decision** —
