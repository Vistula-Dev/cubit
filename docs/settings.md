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

| Key                            | Purpose                                       |
| ------------------------------ | --------------------------------------------- |
| `appearance.fontFamily`        | UI font family and fallback fonts             |
| `appearance.fontSize`          | Base UI font size in pixels                   |
| `appearance.zoom`              | Interface scale; `1` means 100%               |
| `sidebar.groupByProject`       | Group conversations by project                |
| `sidebar.split`                | Percentage of sidebar space for conversations |
| `terminal.fontFamily`          | Terminal font family                          |
| `terminal.fontSize`            | Terminal font size in pixels                  |
| `terminal.cursorBlink`         | Terminal cursor blinking                      |
| `terminal.scrollback`          | Retained terminal history in lines            |
| `conversation.defaultProvider` | Provider for new conversations                |
| `providers`                    | Codex, Ollama, and LM Studio configuration    |

Provider configuration contains `enabled`, `executable`, `home`, `port`, `model`,
and `effort`. The home directory applies to Codex; local server ports apply to
Ollama and LM Studio. Choose default models and efforts from each provider's
reported catalog. Existing conversations retain their selected Model Target.

## Editing and recovery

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
