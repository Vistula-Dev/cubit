# Local application settings

Open **Settings** using the sidebar gear, **File → Settings…**, or Ctrl+, (Cmd+, on macOS). Search for a preference, edit its value,
then select **Save**, or use **Reset to default**. Provider controls remain in the
same screen, including model discovery, default models, reasoning effort, and
encrypted credential management. The **Providers** tab has a separate card for
each provider, health indicators, remaining-quota bars with reset times, and
expandable connection and credential details. Bars are omitted when a provider
does not report usage.

Settings groups sections under **Preferences**, **Agents**, **Connections** and **Cubit**.
In **Connections → Git & GitHub**, choose the default pull request target, configure branch publishing and remove agent credits. Follow the link to **Agents** to choose the commit message and pull request summary models.

**Cubit → Advanced** contains **Reset all saved data** below the JSON editor. The editor uses the same `settings.json` used by the UI. **Open Settings
JSON** opens that file in the operating system's associated editor. The Settings
screen displays its actual location inside Electron's application user-data
directory. Settings are local to this installation, with no account synchronization.

## Preferences

`preferenceSchema` in [`settings.ts`](../src/shared/settings.ts) holds every key with its default and
allowed values, and
[`preferenceFields.ts`](../src/renderer/src/components/settings/preferenceFields.ts) holds its label
and description, which the Settings screen shows. The `providers` key holds the configuration of each
provider.

`agents.maxConcurrentRuns` limits concurrent Work Item Planning, Implementation, and Review Runs
within this application instance. It defaults to 4 and accepts integers from 1 to 16. Lowering it
does not interrupt active Runs; new Runs are rejected until capacity is available. Project and Idea
Conversations do not count toward the limit.

`conversation.whileActive` decides what a message does that is sent while the agent works. `steer`,
the default, adds it to the running Turn, and `queue` sends it after the Turn ends. Ctrl+Shift+Enter
(Cmd+Shift+Enter on macOS) does the opposite for one message. A provider that cannot take messages
during a Turn always queues them.

`conversation.sendWith` decides which key sends a message. With `enter`, the default, Enter always
sends. With `multiline-ctrl-enter`, Enter sends a message of one line, and only Ctrl+Enter sends a
longer one. With `ctrl-enter`, only Ctrl+Enter sends. Where Enter does not send, it adds a line or
continues a list or code block. On macOS, Cmd takes the place of Ctrl. Long text that wraps still
counts as one line.

Provider configuration contains `enabled`, `executable`, `home`, `model`,
and `effort`. The home directory applies to Codex, Claude Code, and
Antigravity. Choose default models and efforts from each provider's
reported catalog. Existing conversations retain their selected Model Target.

The **Fonts** section groups interface, chat, code, and terminal font preferences.
Each field supports selection and manual font-family/fallback entry. Built-in
Google Fonts (JetBrains Mono, Inter, Joan, and Atkinson Hyperlegible) appear before
discovered system fonts. If local font access is unavailable, built-in choices and
manual entry remain available. Google Fonts require network access; otherwise
installed fonts and the configured fallbacks apply. Interface and code fonts
default to JetBrains Mono, chat defaults to Inter, and the terminal independently
defaults to monospace.

**Terminal → Ask before pasting several lines** (`terminal.askBeforeMultilinePaste`) is on by default.
When a shell would run pasted lines immediately, review the text and choose **Paste**,
**Paste as one line** (replace line breaks with spaces), or **Cancel**. **Do not ask again**
turns off the same preference. Shells using bracketed paste handle review themselves.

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
and the light steps, which spares Claude limits. OpenCode models are never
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
Missing parent directories are created. Creation runs only `git init`, with no
initial commit or remote. Git must be available on PATH.

When the destination already exists, nothing is changed until the user chooses
**Use this repository** for a Git repository or **Create the repository here** for a
folder without one, whose files stay untouched. The same choice follows a failed
initialization and a Project that could not be saved.

Agents need a commit to start from. The board of a Project without one offers
**Make first commit…**, which shows the folder, the branch and the files that are not
ignored. The commit is empty unless the files are included. Cubit never changes the
Git configuration; without a name and address it shows Git's own instruction.

Use ordinary JSON without comments or trailing commas. Omitted preferences use
application defaults. Settings that this version does not know, at the top level or
inside `providers`, are ignored. They stay in the file when Cubit saves another
change, never set another setting, and are listed in the **JSON** tab. A window can
save only known settings through the Settings controls. An invalid value of a known
setting produces an error for the whole file; the app retains the last accepted
settings until the file is repaired. At startup, an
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

`providers.json` holds only the encrypted credential.
Projects, Work Items, conversations, workspace layouts, expanded sidebar groups,
unread state, and drafts remain in their existing stores. Credentials never belong
in `settings.json`.

## Adding a preference

Define its type, validation, and default in `src/shared/settings.ts`, add its label
and description to `src/renderer/src/components/settings/preferenceFields.ts`, and connect the consumer through
`useSettings()`. Main-process consumers use `SettingsStore.snapshot()`. Add a test
for nontrivial behavior. Older settings files inherit the new default automatically.
