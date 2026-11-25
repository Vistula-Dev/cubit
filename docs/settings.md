# Local application settings

Open **Settings** using the sidebar gear. Search for a preference, edit its value,
then select **Save**, or use **Reset to default**. Provider controls remain in the
same screen, including model discovery, default models, reasoning effort, and
encrypted credential management. The **Providers** tab has a separate card for
each provider, health indicators, remaining-quota bars with reset times, and
expandable connection and credential details. Bars are omitted when a provider
does not report usage.

The **JSON** tab edits the same `settings.json` used by the UI. **Open Settings
JSON** opens that file in the operating system's associated editor. The Settings
screen displays its actual location inside Electron's application user-data
directory. Settings are local to this installation, with no account synchronization.

## Initial preferences

| Key                                  | Purpose                                                            |
| ------------------------------------ | ------------------------------------------------------------------ |
| `appearance.fontFamily`              | Interface font family and fallback fonts                           |
| `appearance.chatFontFamily`          | Chat message and composer font                                     |
| `appearance.codeFontFamily`          | Markdown inline code and code block font                           |
| `appearance.fontSize`                | Base UI font size in pixels                                        |
| `appearance.zoom`                    | Interface scale; `1` means 100%                                    |
| `sidebar.groupByProject`             | Group conversations by project                                     |
| `sidebar.split`                      | Percentage of sidebar space for conversations                      |
| `terminal.fontFamily`                | Terminal font family                                               |
| `terminal.fontSize`                  | Terminal font size in pixels                                       |
| `terminal.cursorBlink`               | Terminal cursor blinking                                           |
| `terminal.scrollback`                | Retained terminal history in lines                                 |
| `conversation.defaultProvider`       | Provider for new conversations                                     |
| `projects.defaultRepositoryLocation` | Parent folder for new Git repositories (default `~/CubitProjects`) |
| `providers`                          | Codex, Ollama, and LM Studio configuration                         |
| `models.recommendationKey`           | Providers and plans whose recommended models were last answered    |

Provider configuration contains `enabled`, `executable`, `home`, `port`, `model`,
and `effort`. The home directory applies to Codex; local server ports apply to
Ollama and LM Studio. Choose default models and efforts from each provider's
reported catalog. Existing conversations retain their selected Model Target.

The **Fonts** section groups interface, chat, code, and terminal font preferences.
Each field supports selection and manual font-family/fallback entry. Built-in
Google Fonts (JetBrains Mono, Inter, Joan, and Atkinson Hyperlegible) appear before
discovered system fonts. If local font access is unavailable, built-in choices and
manual entry remain available. Google Fonts require network access; otherwise
installed fonts and the configured fallbacks apply. Interface and code fonts
default to JetBrains Mono, chat defaults to Inter, and the terminal independently
defaults to monospace.

## Recommended models

Cubit can fill the per-step model settings (planning, implementation, review, Git and
Ideas) from the connected Claude Code and Codex providers. It reads each plan from
`claude auth status` (`planTier`) and from Codex `account/read` (`planType`).

| Step weight                                                      | Claude Pro, API key or unknown | Claude Max, Team, Enterprise | Codex Plus or unknown | Codex Pro, Business, Enterprise |
| ---------------------------------------------------------------- | ------------------------------ | ---------------------------- | --------------------- | ------------------------------- |
| Heavy: planning, implementation, Idea specification              | Opus, high                     | Opus, high                   | high                  | xhigh                           |
| Medium: review, Idea discussion, discovery and breakdown         | Opus, medium                   | Opus, high                   | medium                | high                            |
| Light: difficulty estimate, commit message, pull request summary | Haiku, low                     | Haiku, low                   | low                   | low                             |

Codex always uses the model it marks as its default, because its model names do not
show a size. Only the reasoning effort scales. With both providers, Claude Code takes the
heavy and Idea steps, while Codex takes review, so a different model checks Claude's work,
and the light steps, which spares Claude limits. OpenCode and local models are never
recommended.

When the set of connected providers or plans changes, a **Recommended models** dialog
previews the steps that have no model yet. **Apply** fills only those steps. Either button
records `models.recommendationKey`, so the dialog returns only after another change.
**Settings → Agents → Use recommended models** opens the same preview at any time and
fills the unsaved draft.

## Editing and recovery

Project creation uses an existing local Git repository by default. Enable **Create
a new Git repository** to choose a parent location and folder name at the end of
the form. The name follows the project name in kebab case until edited manually.
The parent location defaults to the **Default repository location** preference;
`~` resolves to the current user's home directory on Windows, macOS, and Linux.
Missing parent directories are created. Existing destination paths are rejected.
Creation runs only `git init`, with no initial commit or remote. Git must be
available on PATH. If initialization fails, the folder is retained and the error
explains how to retry.

Use ordinary JSON without comments or trailing commas. Omitted preferences use
application defaults. Unknown keys and invalid values produce an error; the app
retains the last accepted settings until the file is repaired. At startup, an
invalid file uses application defaults and displays an error without overwriting
the file. The JSON editor checks for intervening changes before saving. Reload
the JSON after an external edit, copying any unsaved edits first.

Valid edits are applied across open application windows. Terminal appearance
changes update existing terminals without closing their sessions. Provider
connection changes stop the old connection; use **Refresh status and models** or
**Start / connect** to connect again. Connection changes are rejected while a
Conversation Turn is active, and provider changes are rejected during governed
Runs. After stopping active work, reload or save the file again to apply pending
external edits.

Existing provider settings migrate from `providers.json`, which then retains only
the encrypted credential. Existing sidebar preferences migrate from localStorage.
Projects, Work Items, conversations, workspace layouts, expanded sidebar groups,
unread state, and drafts remain in their existing stores. Credentials never belong
in `settings.json`.

## Adding a preference

Define its type, validation, and default in `src/shared/settings.ts`, add its label
and description to `SettingsContent.tsx`, and connect the consumer through
`useSettings()`. Main-process consumers use `SettingsStore.snapshot()`. Add a test
for nontrivial behavior. Older settings files inherit the new default automatically.
