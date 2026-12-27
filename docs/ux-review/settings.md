# Settings, model selection, usage and updates

[Flow map](README.md) · [settings](evidence/settings.md) · [modelTargets](evidence/modelTargets.md) · [sidebar](evidence/sidebar.md) · [diagnostics](evidence/diagnostics.md)

Use the [preference schema](../../src/shared/settings.ts), [field labels](../../src/renderer/src/components/settings/preferenceFields.ts), [provider guide](../provider-settings.md) and [recommendation matrix](../settings.md#recommended-models). Values here describe this checkout, not a particular installation or third-party service guarantee.

### Review status and first questions

All 23 sections are decided. The user answered the eleven questions below on 2026-12-27 and approved the other recommendations. Each **Your decision** line lists what was approved or deferred. The **Today** text was corrected from source at [development snapshot d4e0eda](https://github.com/Vistula-Dev/cubit/tree/d4e0eda). No one ran the app or its tests. Two things were measured on one Windows computer with Claude Code 2.1.358: the free usage request that Cubit sends, and the answer of a signed-out Claude Code. Everything else about how a provider reacts still needs a test. Comparisons with T3 Code use [commit 089d27e](https://github.com/pingdotgg/t3code/tree/089d27e2fcca2ee0b73716728d0a1d9a0df2bb78).

These answers affect several sections.

| Question                                                      | Approved answer                                                         | Where                                                                                                         |
| ------------------------------------------------------------- | ----------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| Should simple settings apply at once?                         | Yes, with **Undo**. Provider connections, JSON and tokens keep a button | [SET-02b to SET-02d](#set-02-save-or-reset-a-preference)                                                      |
| Should Settings stay a dialog?                                | Yes, with a grouped section list                                        | [SET-01b](#set-01-find-a-setting)                                                                             |
| Where does the default model live?                            | One picker in **Agents**                                                | [SET-06b](#set-06-model-defaults)                                                                             |
| What happens to people who switched automatic publishing off? | Their Projects get the new default, without a conversion                | [SET-03i](#set-03-general-and-git)                                                                            |
| Should erasing everything keep a copy?                        | Yes, for 30 days                                                        | [SET-09f](#set-09-erase-installation-data)                                                                    |
| What if an update is ready while agents work?                 | Offer **Restart when finished**                                         | [UPD-01c to UPD-01e](#upd-01-cubit-itself)                                                                    |
| Should Cubit offer sign-in for the coding agents?             | Yes                                                                     | [PROV-03b](#prov-03-codex-and-chatgpt), [PROV-04c](#prov-04-claude-code) and [PROV-05e](#prov-05-antigravity) |
| May **Stop** end an agent's work?                             | Yes, after a question that names the work                               | [PROV-02e](#prov-02-refresh-and-process-ownership)                                                            |
| Should the model picker show the remaining limits?            | Only below 10% or when a limit is used up                               | [PROV-07b and PROV-07c](#prov-07-model-picker)                                                                |
| Should the last usage reading survive a restart?              | Yes, with its day and time                                              | [USE-01i](#use-01-opening-usage)                                                                              |
| May a Codex API key be pasted?                                | Yes, as for ClickUp                                                     | [PROV-03i](#prov-03-codex-and-chatgpt)                                                                        |

## SET-01 Find a setting

**Today** — The gear in the sidebar, **File → Settings…** and Ctrl+comma (Cmd+comma on a Mac) open Settings on **General**. **View → Appearance Settings…** also opens **General**, not **Appearance**. A diagnostic notice opens **Diagnostics** directly. Four tabs hold preferences: **General**, **Appearance**, **Agents** and **Terminal**. **Providers**, **Updates**, **Integrations**, **JSON** and **Diagnostics** follow. Typing in "Search preferences or providers…" replaces the open tab with results from all four preference tabs, plus matching provider cards. Results show their section, such as "Fonts", but not the tab it belongs to. Choosing a tab clears the search and keeps unsaved edits. Settings always starts on **General** again after closing. · [Trace](evidence/settings.md#settingsdialogtsx)

**What search misses** — Search looks for the exact text you type inside a preference's name, key and description. It is not fuzzy, whatever **Fuzzy search by default** says. For providers it knows the name and a few words such as "executable path" and "default model". "API key", "ClickUp", "update" and "reset" find no control of that name, although all four exist in Settings. When only a provider matches, "No matching preferences." and a disabled **Save** appear above the provider card. [Dialog opener](../../src/renderer/src/components/settings/SettingsDialog.tsx), [tabs and search](../../src/renderer/src/components/settings/SettingsContent.tsx) and [provider search](../../src/renderer/src/components/settings/ProviderSettings.tsx).

**Possible problem** — You search Settings for "ClickUp" to replace a token and read "No matching preferences." The token field is under **Integrations**, which search does not cover. You then choose **View → Appearance Settings…** and land on **General**. Several settings approved in other chapters have no section yet.

**Option** — One grouped section list with a fixed home for every setting, and a search that lists results and jumps to the setting, as T3 Code does. The trade-off is one extra step compared with editing directly inside the search results.

**Related Inbox decision** — Provide controls for automatic daily briefing opening, notification categories and optional OS alerts. Include a connected-account overview. See [Inbox](navigation.md#nav-08-inbox-and-account).

**Related decision** — Expose empty-panel behavior and default contextual tools under Appearance. Apply tool defaults to new views. See [NAV-15](navigation.md#nav-15-panels-and-focus).

**Keyboard decision** — Open Keyboard Shortcuts from Preferences, the palette or Ctrl+K then Ctrl+S on Windows. Search, record, compare conflicts and reset bindings. See [NAV-16](navigation.md#nav-16-shortcut-conflicts).

**Related capture decision** — Under Ideas, expose title generation and the optional active-Project default for global capture. See [IDEA-01](ideas.md#idea-01-capture).

**Your decision** — Approved SET-01a to SET-01i. Settings stays a dialog. SET-01j is deferred.

### SET-01 proposed section list

| Group       | Section                   | Contains                                                                                                                                                                                       |
| ----------- | ------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Preferences | **General**               | Default repository location, fuzzy search, formatting buttons                                                                                                                                  |
|             | **Appearance**            | Fonts, size and zoom, Sidebar, Panels and Contextual tools ([NAV-15](navigation.md#nav-15-panels-and-focus))                                                                                   |
|             | **Conversations**         | **Send messages with**, **While the agent works** ([CHAT-08](execution.md#chat-08-send-and-recover))                                                                                           |
|             | **Inbox & notifications** | Opening the daily briefing, categories, system alerts ([NAV-08](navigation.md#nav-08-inbox-and-account)), notices about agents still running ([NAV-13](navigation.md#nav-13-floating-windows)) |
|             | **Terminal**              | Font, size, cursor, scrollback, Session switching, shell keys                                                                                                                                  |
|             | **Keyboard Shortcuts**    | Shortcut editor and `keybindings.json` ([NAV-16](navigation.md#nav-16-shortcut-conflicts))                                                                                                     |
| Agents      | **Agents**                | Default model, a model for each step, recommendations, Context & Compaction, and **Maximum concurrent Runs** if that change is merged                                                          |
|             | **Providers**             | Codex, Claude Code, Antigravity and OpenCode: account, connection, usage                                                                                                                       |
|             | **Ideas**                 | Title generation ([IDEA-01](ideas.md#idea-01-capture)), with a link to the Idea models in **Agents**                                                                                           |
| Connections | **Integrations**          | **Connected accounts** overview, GitHub ([GH-01](github.md#gh-01-sign-in)), ClickUp ([TASK-01](tasks.md#task-01-account-scope))                                                                |
|             | **Git & GitHub**          | Pull request target, agent credits, editing the commit message before a commit ([RUN-07](execution.md#run-07-accept-and-review))                                                               |
| Cubit       | **Updates**               | Cubit and coding agents                                                                                                                                                                        |
|             | **Diagnostics**           | Saved reports                                                                                                                                                                                  |
|             | **Advanced**              | Settings file, **Reset all preferences…**, **Erase all Cubit data…**                                                                                                                           |

### SET-01 recommendations for review

- **SET-01a · Keep** — Open Settings with the gear, **File** or Ctrl/Cmd+comma. Keep one search field at the top that looks through all sections. Changing section keeps unfinished edits.
- **SET-01b · Change** — Use the section list above, with the four group headings. Every setting has exactly one home. A related section links to it and never shows a second copy.
- **SET-01c · Change** — **View → Appearance Settings…** opens **Appearance**. Every link such as **Open Provider Settings** opens the right section and card, scrolls to the setting and highlights it briefly.
- **SET-01d · Change** — Show search results as a list with the setting name and its section, such as "Terminal scrollback · Terminal". Arrow keys move, Enter jumps to the setting. The first Escape clears the search and the second closes Settings.
- **SET-01e · Add** — Include Providers, Integrations, Updates, Diagnostics and Advanced in the search, with everyday words such as "token", "sign in", "limit" and "version". Today "ClickUp" finds nothing.
- **SET-01f · Explain** — With no match, say "No setting matches “clikup”" and offer **Clear search**. Use the shared fuzzy preference from [NAV-07e](navigation.md#nav-07e-remember-the-toggle), so a typing mistake still finds ClickUp.
- **SET-01g · Add** — Mark a section in the list only when something in it failed, for example **Providers** when Claude Code is signed out. Its tooltip names the problem. Healthy sections stay unmarked, as in [FLOW-04](journeys.md#flow-04-pick-up-assigned-work).
- **SET-01h · Change** — Put the description under each setting as text. Today it is only a tooltip on a question mark. Move the technical key, such as `terminal.scrollback`, into the setting's menu as **Copy setting key**.
- **SET-01i · Protect** — In a narrow window replace the section list with one **Section** menu above the content. No setting may need sideways scrolling at 400 px, the smallest window Cubit allows.
- **SET-01j · Defer** — Show settings in the Command Palette under a **Settings** heading, as T3 Code does. Choosing one opens Settings at that place.

**Application work** — Commands and links need to name a section and a setting. An event for **Open Provider Settings** exists, but it opens **General** and nothing sends it. Search needs one index for all sections.

### SET-01 examples to verify

1. Search for "token", press Enter on **ClickUp**. Verify that **Integrations** opens, the ClickUp card is highlighted and nothing was saved. Search "scrollback" and verify the result names **Terminal**.
2. Edit a Codex path without applying it, then follow a search result to **Appearance** and return. Verify the typed path is still there and still marked as not applied.
3. Sign out of Claude Code and open Settings in a second window. Verify both windows mark only **Providers**, and that the mark disappears in both after signing in.

## SET-02 Save or reset a preference

**Today** — All preferences in **General**, **Appearance**, **Agents** and **Terminal** share one unsaved draft. **Save** below any of these tabs writes every changed preference, also those on other tabs. Nothing changes on screen before that. **Reset to default** only puts the original value in the field, so it needs **Save** too. Closing Settings with changed preferences asks "Save your changes before closing settings?" with **Cancel**, **Discard** and **Save**. Each provider card, the JSON text and a typed ClickUp token are separate drafts with their own buttons. They survive switching tabs. **Reset provider settings** is not a draft: it saves at once and without a question. · [Trace](../../src/renderer/src/components/settings/usePreferenceDraft.ts)

**What gets lost** — The question on closing covers preferences only. Escape, the close button or a click outside throws away unsaved provider settings, JSON edits and a typed ClickUp token without a word. **Choose executable** and **Choose Codex home** save immediately and drop other unsaved edits on that card. One invalid value, shown as "Enter a valid value before saving.", disables **Save** for all preferences, even if it is on another tab. If saving fails, the edits stay and the error appears at the top. No draft survives a restart. [Close question](../../src/renderer/src/components/settings/SettingsContent.tsx), [provider drafts](../../src/renderer/src/components/settings/useProviderDrafts.ts), [provider actions](../../src/main/providers/registerProviders.ts) and [saving](../../src/main/settings/SettingsStore.ts).

**Possible problem** — You raise the UI font size, turn off Antigravity, type a new Codex home and edit the JSON. **Save** stores only the font size. When you close, Cubit asks nothing about the other three and they are gone. **Reset to default** waits for Save, but **Reset provider settings** next door acts at once.

**Option** — Apply simple settings at once, as T3 Code does, with **Undo** beside each change. Keep a button only where a half-typed value would do harm: provider connection, JSON and account tokens. The trade-off is that a mistaken click takes effect immediately. The alternative is one **Save changes** bar for the whole dialog. It is familiar, but every switch then takes two steps, and today one rejected provider value would block all other changes too.

**Your decision** — Approved SET-02a to SET-02k. Simple settings apply at once with **Undo**. Connections, JSON and tokens keep a button and ask before closing.

### SET-02 recommendations for review

- **SET-02a · Keep** — Apply changes in all open windows, check every value before storing it, and offer a reset on each setting. The settings file is replaced in one step, so a crash leaves the old or the new version.
- **SET-02b · Change** — Apply switches, lists and model pickers when chosen. Apply text and numbers on Enter or when leaving the field, never on each key. Remove the general **Save** button.
- **SET-02c · Add** — After a change show "Saved" and **Undo** beside that setting until the section or Settings is closed. **Undo** restores the previous value, not the default. Announce "Terminal font size saved" once to screen readers.
- **SET-02d · Change** — Give provider cards the same rule. **Enabled** applies at once. Executable and home are a small form with **Apply connection** and **Discard**, because applying them stops the provider. **Choose…** fills the field and does not save by itself.
- **SET-02e · Protect** — When closing with unapplied edits, use the one dialog from [NAV-14](navigation.md#nav-14-leaving-a-draft). List each, for example "Codex connection: home folder" and "Settings file: 2 changes", with **Save**, **Discard changes** and **Cancel**. Quitting Cubit follows the same rule.
- **SET-02f · Recover** — If a value cannot be saved, leave it in the field and say why beside it: "Enter a number from 10 to 24." Offer **Try again** or **Restore 16**. Other settings keep working. Several saves in the closing dialog succeed or fail one by one.
- **SET-02g · Protect** — Name a typed but unused ClickUp token in the closing dialog and offer only **Discard** or **Go back**. Never store it as a recovery draft, because it is a secret.
- **SET-02h · Protect** — Save only the setting that changed. If another window changes the same setting while you type, keep your text and show "Changed to 18 in another window" with **Use 18**.
- **SET-02i · Change** — Before **Reset provider settings** runs, list what changes: "Codex: home folder, default model". Offer **Reset** and **Cancel**. Say that sign-in and a saved API key stay.
- **SET-02j · Add** — In **Advanced** offer **Reset all preferences…**. It lists the changed settings with old and default values. Projects, accounts and provider connections stay. **Undo** follows SET-02c. This gives people a safe choice before [SET-09](#set-09-erase-installation-data).
- **SET-02k · Protect** — Save a connection change first and stop the provider afterwards. Today a save that fails, for example because the file changed, can already have stopped the provider.

**Application work** — Errors must belong to one setting instead of the whole request. Drafts of a connection or of the JSON text need recovery without secrets. [NAV-14](navigation.md#nav-14-leaving-a-draft) example 3 saves a preference in a Settings tab while closing. Settings stays a dialog, and with SET-02b that question appears only for connections, JSON and tokens.

**Still to verify** — Whether an emptied number field silently keeps its earlier value.

### SET-02 examples to verify

1. Switch off cursor blinking and close Settings. Verify there was no question, the open terminal changed and the value is there after a restart. Repeat and choose **Undo**.
2. Type a Codex home, edit the JSON to an invalid value and close. Verify one dialog names both. Choose **Save** and verify the Codex connection is applied, the JSON stays open with its error and no text is lost.
3. Change the font size while an implementation Run works. Verify it applies. Change the Codex home during the same Run and verify a clear refusal that names the Run and keeps the typed path.

## SET-03 General and Git

**Today** — **General** has five preferences. **Default repository location** starts at `~/CubitProjects` and only fills in the parent folder when you create a repository. **Default pull request target** is **Project default branch**, or **Work Item source branch** if you change it. **Automatically publish new task branches** is on. It pushes the starting commit to GitHub as soon as a task branch is created, in every connected Project. **Work item rich text controls** and **Fuzzy search by default** are also on. Three related choices are elsewhere: **Group conversations by project** and **Sidebar conversation space** (50%, from 15 to 85) under **Appearance**, and **Remove agent credits** (on) under **Agents → Git**. · [Trace](../../src/renderer/src/components/settings/preferenceFields.ts)

**What changes at once** — Settings needs **Save**. The sidebar does not: dragging the divider or switching the grouping writes the same preferences immediately. All open windows follow. The publication preference is read when a branch is created, so switching it off stops later pushes but leaves published branches on GitHub. The repository location is not checked when you save it. A wrong folder shows up only when you create a repository. [Defaults](../../src/shared/settings.ts), [publication](../../src/main/integrations/github/GitHubBranchPublication.ts), [sidebar divider](../../src/renderer/src/components/sidebar/Sidebar.tsx) and [repository form](../../src/renderer/src/components/projects/RepositoryCreationFields.tsx).

**Possible problem** — **General** mixes a search option with rules for what leaves your computer. **Remove agent credits** also changes merge messages, yet it sits under **Agents**. **Work item rich text controls** also hides the buttons in the Project editor. For "Detect first launch of the day" you have to look in two places to know what a pull request will contain.

**Option** — Put everything that affects commits and pull requests into **Git & GitHub** and leave everyday preferences in **General**. The trade-off is one more section in the list.

**Approved for global Search** — The global Search toggle and Settings share one persisted fuzzy preference. [NAV-07e](navigation.md#nav-07e-remember-the-toggle)

**Your decision** — Approved SET-03a to SET-03i. Existing Projects get the default from GH-05, without a conversion, also if publishing had been switched off. The new default from [CMP-12](comparison.md#cmp-12-save-and-push) means that Cubit pushes nothing until the user clicks.

### SET-03 recommendations for review

- **SET-03a · Keep** — **Default repository location** applies only to new repositories. Existing Projects stay where they are. `~` means your home folder and missing folders are created with the repository.
- **SET-03b · Change** — Move **Default pull request target** and **Remove agent credits** to **Git & GitHub**, together with **Let me edit the commit message** from [RUN-07m](execution.md#run-07-accept-and-review). Keep the commit and pull request models in **Agents** and link to them.
- **SET-03c · Explain** — Remove **Automatically publish new task branches**. In its place say "Pushing is set in each Project" and list the Projects with their choice, each linking to **Push work** from [GH-05](github.md#gh-05-automatic-branch-publication).
- **SET-03d · Add** — Add **Choose folder…** to **Default repository location** and show the full path below, such as `C:\Users\Anna\CubitProjects`. If it does not exist, say "Will be created with your first new repository". A file or an unreachable drive is an error here, not later.
- **SET-03e · Explain** — Under **Default pull request target** say "Only the suggested choice. You can change it in every pull request." Name the fallback: if the source branch is gone, the Project's target is used.
- **SET-03f · Change** — Update the text of **Remove agent credits** to name what it covers: commits, pull request descriptions and merge messages, including automatic merge after [GH-13](github.md#gh-13-auto-merge-per-pr). Rebase merges keep their messages. Existing commits are never rewritten.
- **SET-03g · Change** — Rename **Work item rich text controls** to **Show formatting buttons** and say "In Work Items and Project descriptions. Markdown works either way."
- **SET-03h · Change** — Describe **Fuzzy search** as one shared choice: "Also changes with the switch in Search." Today the text says that switch affects only the current search, which [NAV-07e](navigation.md#nav-07e-remember-the-toggle) replaced.
- **SET-03i · Explain** — When GH-05 arrives, every existing Project gets its normal default, **Only when I click**, also if the user had automatic publishing switched on. There is no conversion. Say this under **What's new** and link to the list from SET-03c, so that nobody relies on a backup that no longer happens.

**Application work** — SET-03c and SET-03i ship together with [GH-05](github.md#gh-05-automatic-branch-publication). The old value is not converted. The removed key must not make the settings file invalid, see SET-08e.

### SET-03 examples to verify

1. Set the location to a new folder on drive D and create a repository. Verify the folder is created there and that Daily Briefing did not move.
2. Turn off **Remove agent credits**, then commit and open a pull request for "Detect first launch of the day". Verify the credits stay in both, and that the setting has the same value in a second window.
3. Unplug the drive of the default location and open **General**. Verify a visible error, an unchanged saved path and a working **Choose folder…**.
4. Start with automatic publishing on and install the version with GH-05. Verify that Daily Briefing says **Only when I click**, that **What's new** explains it and that nothing is pushed when an agent finishes new work.

## SET-04 Type and scale

**Today** — **Appearance** sets the fonts and size of the whole interface. **Interface font** and **Code font** start as JetBrains Mono, **Chat font** as Inter. Each field lists four fonts that come with Cubit, then the fonts installed on your computer, up to 50 suggestions. You can also type any font name with fallbacks. **UI font size** starts at 16 and accepts 10 to 24 pixels. **UI zoom** starts at 1 and accepts 0.75 to 2. Zoom enlarges everything, including text already made larger by the font size. There is no sample. The new look appears after **Save**, in all open windows. **Terminal font family** is in the same **Fonts** section. · [Trace](evidence/settings.md#fontpreferencetsx)

**When it goes wrong** — If Cubit cannot read the installed fonts, the list simply ends after the four built-in ones, with no message. A mistyped font name is saved without a warning, and the text falls back to another font. After a size or zoom that is too large, the way back is **Reset to default** and **Save** in Settings, or editing `settings.json` in another program, which Cubit applies right away. There is no menu item or shortcut for zoom. [Font list](../../src/renderer/src/components/settings/fonts.ts), [font field](../../src/renderer/src/components/settings/FontPreference.tsx), [applying the look](../../src/renderer/src/components/settings/SettingsProvider.tsx) and [allowed values](../../src/shared/settings.ts).

**Possible problem** — You set **UI font size** to 24 and **UI zoom** to 2 and choose **Save**. Text is now three times as large as normal, because the two multiply. In a small window the reset arrow may be far outside the view. Cubit has no keyboard shortcut to undo it.

**Option** — Show the result immediately, offer an easy way back and ask only when the size becomes extreme. The trade-off is a short question after a very large zoom.

**Your decision** — Approved SET-04a to SET-04g. SET-04h is deferred. The later decision in [CMP-22](comparison.md#cmp-22-light-mode-and-contrast) adds a light mode and later a theme editor.

### SET-04 recommendations for review

- **SET-04a · Keep** — Offer the four included fonts first, then installed fonts, and allow typing any font with fallbacks. Included fonts and typing still work if Cubit cannot read the installed fonts.
- **SET-04b · Add** — Show a small sample beside the fonts: a card "Detect first launch of the day", one chat message and one line of code. It uses the typed values before they are applied. Say in it "Sample".
- **SET-04c · Explain** — If a typed font is not installed, say "“Fira Kode” was not found. Cubit uses Inter instead." Keep the typed text, because the font may be installed later. If installed fonts cannot be listed, say so once.
- **SET-04d · Change** — Show zoom as a percentage: **100%**, from 75% to 200%. Explain the difference: "Font size changes text. Zoom changes everything." Show the combined effect, such as "Text appears at 150% of normal size".
- **SET-04e · Protect** — If text would appear larger than twice the normal size, ask **Keep this size?** with **Keep** and **Restore**. Restore by itself after 15 seconds without an answer. The question is always shown at normal size.
- **SET-04f · Add** — Add **Zoom In**, **Zoom Out** and **Reset Zoom** to the **View** menu, with the VS Code keys approved in [NAV-16](navigation.md#nav-16-shortcut-conflicts). They change the same saved zoom. **Reset Zoom** works even when Settings does not fit on the screen.
- **SET-04g · Verify** — At 200% zoom and a 400 × 300 window, every control in Settings must stay reachable by keyboard and by scrolling up and down.
- **SET-04h · Defer** — Separate sizes for chat and code. Light mode and a theme editor were added later in [CMP-22](comparison.md#cmp-22-recommendations-for-review).

**Application work** — SET-04e needs a pending size that is not saved until it is confirmed. [Local application settings](../settings.md) still says that Google Fonts need the network, but all four fonts are included.

**Still to verify** — Whether Settings stays usable at the largest size in the smallest window.

### SET-04 examples to verify

1. Choose Atkinson Hyperlegible for chat. Verify the sample, an open Conversation and a second window change, and that code keeps its own font after a restart.
2. Set size 24 and zoom 200% and touch nothing. Verify the previous values return after 15 seconds and are the saved ones. Repeat, close Cubit during the question and verify the old size on the next start.
3. Refuse access to installed fonts. Verify the four included fonts are listed, a typed name can be saved and one short explanation is shown.

## SET-05 Terminal appearance

**Today** — The **Terminal** tab sets **Terminal font size** (15, from 8 to 32), **Terminal cursor blinking** (on) and **Terminal scrollback**. Scrollback is the number of lines kept above the visible part. It starts at 1,000 and accepts 0 to 100,000. The font is not here. **Terminal font family** is under **Appearance → Fonts** and starts as the system's monospace font. After **Save**, all open terminals take the new values at once. Shells and running commands are not restarted. Colors follow Cubit's theme and cannot be changed. There is no sample of the result. · [Trace](../../src/renderer/src/models/terminalOptions.ts)

**What you can lose** — Lowering the scrollback applies to terminals that already hold more lines. Cubit gives no warning and does not say how many lines will go. Cubit passes the new limit straight to the terminal component. From the way that component works, lines above the limit are dropped and do not return when you raise the number again. This still needs a test. A font without fixed-width letters is accepted, although the description recommends a monospace font. [Applying to open terminals](../../src/renderer/src/components/terminal/useTerminals.ts), [field texts](../../src/renderer/src/components/settings/preferenceFields.ts) and [allowed values](../../src/shared/settings.ts).

**Possible problem** — A failing build in the Daily Briefing terminal printed 900 lines. You lower **Terminal scrollback** to 200 to save memory. All open terminals drop their older lines at once, and raising the number again does not bring them back. The setting looks as harmless as the cursor.

**Option** — Keep live changes for font, size and cursor. Treat a smaller scrollback as a deletion and ask first. The trade-off is one question in a rare case.

**Related decision** — Expose Session switching under Terminal with Follow active workspace, Follow active Project and Keep selected terminal. See [NAV-15](navigation.md#nav-15-panels-and-focus).

**Keyboard decision** — Expose shell routing, command exceptions and chord handling alongside terminal preferences. See [NAV-16](navigation.md#nav-16-shortcut-conflicts).

**Your decision** — Approved SET-05a to SET-05f.

### SET-05 recommendations for review

- **SET-05a · Keep** — Apply font, size and cursor blinking to open terminals without restarting a shell or stopping a command. Hidden terminals get the same values.
- **SET-05b · Protect** — Before a smaller scrollback removes output, ask "3 open terminals keep only their last 200 lines. Older lines are deleted." Offer **Delete older lines**, **Only for new terminals** and **Cancel**. Do not ask if nothing would be lost.
- **SET-05c · Explain** — Rename it **Lines to keep** and say "Lines you can scroll back to in each terminal. Default 1,000." At 0 say "You cannot scroll back." Above 20,000 say "Uses more memory in every open terminal."
- **SET-05d · Add** — Show a two-line sample with the chosen font, size and cursor beside these settings. Follow the reduced motion setting of the operating system by not blinking.
- **SET-05e · Explain** — If the chosen font is not monospace, say "Columns may not line up in this font." Allow it anyway.
- **SET-05f · Change** — Keep the terminal font here only and list it no longer under Appearance → Fonts. A link in Appearance leads here. Session switching and shell keys follow [NAV-15](navigation.md#nav-15-panels-and-focus) and [NAV-16](navigation.md#nav-16-shortcut-conflicts).

**Application work** — SET-05b needs a scrollback value per terminal for **Only for new terminals**.

**Still to verify** — That a smaller scrollback really deletes lines. This was concluded from the source of the terminal component.

### SET-05 examples to verify

1. Start a long test in a terminal and raise the font size. Verify the test continues, the text reflows and the same size is used in a new terminal after a restart.
2. With 900 lines of output set **Lines to keep** to 200 and choose **Cancel**. Verify all lines are still there and the setting is unchanged. Repeat with **Only for new terminals**.
3. Change the size in one window while a terminal is open in a floating window. Verify both change and no shell ended.

## SET-06 Model defaults

**Today** — **Agents** has a model and effort for each of ten steps: difficulty estimate, planning, implementation, review, commit message, pull request summary and four Idea steps. All start empty. **Default conversation provider** starts as Codex and decides which provider new Conversations use. Each provider card has its own **Default model** and **Reasoning effort**. The start dialogs for planning, implementation and review show the model they will use and let you change it for that start only. An existing Conversation keeps its model when you change a default. To empty a step again, use the icon **Reset to default** and **Save**. · [Trace](evidence/modelTargets.md#modeltargetselecttsx)

**What an empty step uses** — It depends on the step. Planning and estimates follow the default provider and its default model. Implementation does not: it takes the first available model of any provider, starting with Codex. Review takes the implementation model. Commit messages use the model of the Run, and the other Idea steps use the model of the discussion. If the saved **Idea discussion model** is not available, Cubit uses the default model without telling you. If a provider no longer lists its saved **Default model**, Cubit uses the first one in its list. [Planning dialog](../../src/renderer/src/components/conversations/stages/StartPlanningModal.tsx), [implementation dialog](../../src/renderer/src/components/conversations/stages/StartImplementationModal.tsx), [Idea models](../../src/main/conversations/ModelTargets.ts) and [default model](../../src/main/providers/ProviderManager.ts).

**Possible problem** — You choose Opus as **Default model** on the Claude Code card and start a new chat in Daily Briefing. It uses Codex, because **Default conversation provider** in another section still says Codex. A default on a provider card does nothing unless that provider is also the default. A step without a model says only "Select a model target", not what will run.

**Option** — One default model in **Agents**, and under it a list of steps that each say **Same as default** or name their own model. The trade-off is that the choice leaves the provider cards.

**Discussion decision** — Allow per-discussion harness and model selection. Show the research target before sending and surface unavailable providers without silently switching. See [IDEA-03](ideas.md#idea-03-discuss).

**Related compaction decision** — [IDEA-04](ideas.md#idea-04-evidence-budget) applies across [agent workflows](execution.md#automatic-compaction-across-workflows). Later, expose Settings → Agents → Context & Compaction with automatic mode on by default and per-provider overrides. Explain native behavior that cannot be disabled. In manual mode warn before capacity runs out and offer Compact now or Continue in new chat. Keep subscription usage separate.

**Your decision** — Approved SET-06a to SET-06g. One **Default model** in **Agents** replaces the defaults on the provider cards. SET-06h is deferred.

### SET-06 recommendations for review

- **SET-06a · Keep** — A separate model for each step: estimate, planning, implementation, review, commit message, pull request summary and four Idea steps. Existing Conversations and started Runs keep the model they have.
- **SET-06b · Change** — Put one **Default model** picker first in **Agents**, with provider, model and reasoning effort. Remove **Default conversation provider** and the default model from the provider cards. A card only says "Default for new Conversations" with a link.
- **SET-06c · Explain** — Show for every step without its own model what will be used: "Same as default: GPT-5 · Codex", "Same model as implementation" for Review or "Model of the Run" for commit messages. Never show an empty picker.
- **SET-06d · Change** — Replace the reset arrow on a step with the choice **Same as default** at the top of its picker. Choosing it removes the step's own model.
- **SET-06e · Protect** — If a saved model is unavailable, keep it and say "Claude Code is signed out" with **Open Provider Settings**. Never fall back silently. Today a new Idea discussion quietly uses the default model instead, which [IDEA-03](ideas.md#idea-03-discuss) rules out.
- **SET-06f · Explain** — Say "Changes apply to new work. 2 active Runs keep their model." The start dialogs name the source, as decided in [RUN-01](execution.md#run-01-start-planning) and [CHAT-02](execution.md#chat-02-select-a-target). A choice made there never changes these defaults.
- **SET-06g · Change** — Allow changing the default model while a Run works. Today Cubit refuses with "Provider is busy. Stop it before changing settings", although nothing has to stop. Keep the refusal for connection changes only.
- **SET-06h · Defer** — In the start dialogs offer **Use for future implementations** beside a changed model. It saves that step's default without opening Settings.

**Application work** — SET-06b can write the two values that exist today, the default provider and its model. SET-06g needs the busy check to look only at connection changes. [RUN-03g](execution.md#run-03-plan-iterations) already changes the default for implementation.

### SET-06 examples to verify

1. Set the default to Opus and leave Planning on **Same as default**. Start planning "Detect first launch of the day". Verify the dialog preselects Opus and says where it comes from. An older Codex chat keeps Codex.
2. Sign out of Claude Code and create an Idea discussion that defaults to Opus. Verify nothing is sent to Codex, the reason is shown and the draft stays.
3. Change the default model in one window during a Run in another. Verify the Run keeps its model and the new default appears in both windows.

## SET-07 Recommendations

**Today** — When Cubit first sees which plans Claude Code and Codex have, it opens **Recommended models**. The dialog lists each step that has no model, with a suggested model and effort. With both providers connected, Claude Code gets planning, implementation and the Idea steps. Codex gets review, estimates, commit messages and pull request summaries. **Apply** saves this at once and never replaces a model you chose. **Not now** saves nothing except that you were asked. The same dialog opens from the wand icon **Use recommended models** under **Agents**. There **Apply** only fills the unsaved draft, so you still need **Save**. · [Trace](evidence/settings.md#modelrecommendationprompttsx)

**When it comes back** — Cubit remembers only the last combination of connected providers and plans. Escape and the close button count as **Not now**. If Claude Code is briefly signed out at the next check, the combination changes and the dialog appears again with Codex for every empty step. It can appear once more when Claude Code is back. The dialog does not say which plan it found or why it suggests a model. An unknown plan is treated like a small one. When every step has a model it says "Clear a step to fill it from here", but the control is called **Reset to default**. [Prompt](../../src/renderer/src/components/settings/ModelRecommendationPrompt.tsx), [rules](../../src/shared/modelRecommendations.ts) and [manual action](../../src/renderer/src/components/settings/RecommendedModelsAction.tsx).

**Possible problem** — You start typing a Work Item and a **Recommended models** dialog opens over it. **Not now**, × and Escape all count as an answer. If Claude Code signs out later, the provider combination changes and the dialog can return. After you once applied Codex-only suggestions, connecting Claude Code changes nothing until you reset the steps one by one.

**Option** — Replace the automatic dialog with a quiet notice and one comparison table that can also change steps you already set. The trade-off is that some people will overlook the notice.

**Your decision** — Approved SET-07a to SET-07h.

### SET-07 recommendations for review

- **SET-07a · Keep** — Wait until the providers were checked, never change a step you set yourself without asking, and keep **Use recommended models** in **Agents** available at any time.
- **SET-07b · Change** — Show a dismissible notice instead of a dialog: "Cubit can suggest models for 9 steps" with **Review** and **Dismiss**. On first use it belongs in the checklist from [FLOW-01](journeys.md#flow-01-first-five-minutes). Never move the keyboard focus.
- **SET-07c · Change** — Show a table with **Step**, **Now**, **Suggested** and a checkbox. Preselect steps without their own model. Steps you set are listed unchecked, so you can replace several at once.
- **SET-07d · Explain** — Give one reason per group: "Large steps: strongest model on your Max plan", "Review: a different provider checks the work", "Short texts: smallest model, saves your limits". If the plan is unknown, say so.
- **SET-07e · Change** — **Apply 7 changes** saves immediately from both places and offers **Undo**, following [SET-02](#set-02-save-or-reset-a-preference). Today the notice saves at once, but the same button inside Settings only fills a draft.
- **SET-07f · Protect** — Show the notice again only when a provider or plan is new. A provider that signs out and back in is not new. Dismissing in one window dismisses it everywhere.
- **SET-07g · Recover** — If saving fails, keep the table open with its checkboxes and show the reason. Today the dialog closes before the result is known.
- **SET-07h · Explain** — Say "These models stay until you change them, also when a provider releases a newer one." If no provider is ready, keep the button and name the one to connect, with a link.

**Application work** — SET-07f needs a list of providers and plans already seen instead of one combined key.

### SET-07 examples to verify

1. Connect Codex and Claude Code with Review already set by hand. Open **Review**. Verify nine steps are checked, Review is listed unchecked with your model, and **Undo** restores every step.
2. Dismiss the notice, sign out of Claude Code, restart and sign in again. Verify it does not return. Then connect a provider for the first time and verify it does.
3. Make the settings file unwritable and apply. Verify the table stays with the reason and no step claims to be changed.

## SET-08 JSON and external edits

**Today** — The **JSON** tab edits the same `settings.json` as the rest of Settings. **Open Settings JSON** opens the file in another program, and Cubit applies a valid change within moments, in all windows. Missing keys use the defaults. A comment, an unknown key or one invalid value makes Cubit refuse the whole file. While Cubit runs, it then keeps the last accepted settings. If the file changes while you edit it in Cubit, **Save JSON** is disabled and a message says to reload or copy your edits first. **Reload JSON** replaces your text without asking. Most errors name the key. A syntax error gives no line number. · [Trace](evidence/settings.md#settingsjsontsx)

**When the file is broken at startup** — Cubit starts with all default settings and shows only the file error. It does not say that defaults are active. That matters: automatic branch publishing is on again, disabled providers are enabled and started, and custom provider folders are ignored, so another account may be used. Cubit does not overwrite the broken file. Every other save in Settings and the sidebar fails with the same error until the file is repaired. Only **Save JSON** with valid text replaces it. Provider changes made in the file during a Run wait in the file and are not applied automatically when the Run ends. [Loading and saving](../../src/main/settings/SettingsStore.ts), [JSON editor](../../src/renderer/src/components/settings/SettingsJson.tsx), [defaults](../../src/shared/settings.ts) and [provider startup](../../src/main/providers/registerProviders.ts).

**Possible problem** — You edit `settings.json` in your own editor and leave a comma too many. Cubit keeps the last values and shows an error. After a restart it runs with all defaults instead. A provider you had turned off is on again, a custom Codex home is ignored and task branches are published automatically. Until the file is repaired, no setting can be changed in the normal sections either.

**Option** — Start with the last valid settings, point to the exact mistake and offer repair in one place. The trade-off is one extra copy of the settings file.

**Keyboard decision** — Give keybindings.json a dedicated editor sharing its overrides with Keyboard Shortcuts. Keep shortcut rules separate from general settings JSON. See [NAV-16](navigation.md#nav-16-shortcut-conflicts).

**Your decision** — Approved SET-08a to SET-08i.

### SET-08 recommendations for review

- **SET-08a · Keep** — One file for the dialog and the JSON editor, omitted settings use defaults, a broken file is never overwritten and valid edits reach every window. Tokens and keys are never in this file.
- **SET-08b · Protect** — Keep a copy of the last valid settings and start with it when the file is broken. Say "settings.json has a mistake. Cubit uses your settings from 27 December, 10:42." If there is no copy, say that defaults are used.
- **SET-08c · Explain** — Name line and problem: "Line 14: a comma is missing" or "Terminal font size must be from 8 to 32". Offer **Go to line**. Today a typing mistake says only "Invalid settings JSON."
- **SET-08d · Recover** — Show the problem as a notice in Cubit until it is solved, with **Open editor**, **Restore last valid file** and **Keep editing in my editor**. Restoring keeps the broken file as `settings.broken.json`.
- **SET-08e · Change** — Ignore an unknown setting, keep it in the file and list it: "Not used by this version: `github.autoPublishBranches`". Today one unknown name makes the whole file invalid, so removing a setting in an update could reset everything.
- **SET-08f · Protect** — If the file changed while you edit, compare setting by setting. Keep both changes when they differ. For the same setting offer **Keep mine** and **Use file**. A preference changed in another section must not block **Save JSON**.
- **SET-08g · Protect** — Before **Reload JSON** drops your text, ask and offer **Copy my text**. Reload without a question if you changed nothing. Closing follows [SET-02e](#set-02-save-or-reset-a-preference).
- **SET-08h · Change** — If the file is broken, disable the normal settings with one sentence and a link to the repair. Today every single save fails with the same message.
- **SET-08i · Change** — Move the file path and **Open Settings JSON** from the top of every section to **Advanced**. Add **Show in folder**. Label the editor with line numbers and let Tab leave it, so keyboard users are not trapped.

**Application work** — SET-08b needs a second file with the last valid settings. SET-08e changes a rule in [Local application settings](../settings.md), which rejects unknown keys today. GH-05 removes a key that many settings files contain, so SET-08e or a file update must ship before it or with it.

**Still to verify** — Whether a file saved with a byte order mark is rejected.

### SET-08 examples to verify

1. Turn off Antigravity, break the file by hand and restart. Verify Antigravity is still off, the notice names the line and the broken file is unchanged on disk. Restore and verify both files.
2. Edit the terminal size in the JSON, then change the zoom in **Appearance** and save the JSON. Verify both new values are stored.
3. Add an unknown name with your own editor while two windows are open. Verify all other settings work in both, the name is listed and it is still in the file after the next change.

## SET-09 Erase installation data

**Today** — A red **Reset all saved data** button sits below every Settings tab. It asks for confirmation once, with **Delete data and restart** and **Cancel**. Cubit then closes terminals, stops providers and Conversations, and deletes its own records: Projects, Ideas, Work Items, Conversations, attachments, settings, the Codex key, the ClickUp token, GitHub links, diagnostic reports and window layouts. The confirmation does not mention Ideas or diagnostic reports. Repositories, branches, pull requests and worktrees stay, and so do the logins of GitHub CLI and the provider CLIs. Afterwards Cubit starts again empty. An active Run blocks the reset. An ordinary Conversation Turn does not, it is stopped. · [Trace](evidence/settings.md#settingscontenttsx)

**When it fails** — During any Run the message is "Stop the active Implementation Run before resetting saved data.", even for planning or review. If deleting fails half way, for example because a file is locked, the part already deleted is gone. The message says "Settings could not be saved." Cubit stays open, but agents no longer start until you restart it. There is no list of what will be deleted, no export and no undo. The kept worktrees remain in Cubit's data folder under internal names, and no screen shows them after the reset. [Order of the reset](../../src/main/AppLifecycle.ts), [deleted files](../../src/main/persistence/resetPersistentState.ts), [startup wiring](../../src/main/index.ts) and [confirmation](../../src/renderer/src/components/settings/SettingsContent.tsx).

**Possible problem** — You want to undo a few preferences, scroll down and see the red button **Reset all saved data**. It is at the bottom of every section. Two clicks later all Projects, Conversations and attachments are gone for good. The text says worktrees are preserved, but not where. A folder with uncommitted work on "Detect first launch of the day" is then hard to find.

**Option** — Move it to **Advanced**, show exactly what would go, require typing and keep a recovery copy for 30 days. The trade-off is that disk space is freed later, unless you explicitly delete at once.

**Your decision** — Approved SET-09a to SET-09i. Cubit keeps a recovery copy for 30 days unless the user chooses immediate deletion.

### SET-09 recommendations for review

- **SET-09a · Change** — Show **Erase all Cubit data…** only at the end of **Advanced**, under **Reset all preferences…**. It is an ordinary button, not a red one. It opens a separate dialog and deletes nothing by itself.
- **SET-09b · Explain** — List what goes, with numbers: "3 Projects, 5 Ideas, 41 Work Items, 28 Conversations, 12 attachments, diagnostic reports, all settings, saved ClickUp token and Codex key". Name unsaved drafts. **Cancel** has the focus.
- **SET-09c · Explain** — List what stays: repositories, branches, worktrees, ClickUp tasks, GitHub, and the sign-ins of Codex, Claude Code and GitHub CLI. Mark worktrees with uncommitted changes: "2 of 5 contain work that exists nowhere else."
- **SET-09d · Protect** — Require typing **ERASE**. Only then does **Erase and restart** become available. Enter in the text field does nothing. After closing the dialog, start again from the beginning.
- **SET-09e · Protect** — Do not start while a Run, a chat answer or a setup command works. Name each one with **Go to Run**. Open terminals are listed and closed only after confirmation.
- **SET-09f · Protect** — Move the data to a recovery folder and keep it for 30 days. Remove saved tokens and keys at once. A checkbox **Delete immediately, without a recovery copy** is off and says "This cannot be undone."
- **SET-09g · Recover** — After the restart, show "Your data was erased. A copy is kept until 26 January." with **Restore** and **Delete copy now**. Keep both in **Advanced**. If new work exists by then, restoring sets it aside as its own copy and never mixes the two.
- **SET-09h · Add** — Write a list of the remaining worktrees with Project, Work Item, branch and folder. Save it with the recovery copy and offer **Show worktrees** after the restart. Without it, their folders carry only an internal ID.
- **SET-09i · Recover** — If a file is locked, put everything back, name the file and offer **Try again**. Cubit must work normally afterwards. Today a failure halfway can leave part of the data deleted and Cubit unable to start agents until you restart it.

**Application work** — The data must be moved instead of deleted, and restored at the next start. After a failure, everything that was stopped has to start again. Worktrees need a check for uncommitted work.

**Still to verify** — Whether deleted records come back after a failed reset, and whether a reset also installs a waiting update.

### SET-09 examples to verify

1. Open the dialog with three Projects and choose **Cancel**, then Escape, then Enter in the empty text field. Verify that nothing was closed, deleted or restarted each time.
2. Erase and restore after the restart. Verify Projects, Conversations and settings are back, tokens must be entered again and the worktree of "Detect first launch of the day" is linked again.
3. Lock an attachment in another program and erase. Verify all data is still there and that a new Conversation can start without restarting.
4. Start a Run in a second window while the dialog is open. Verify that **Erase and restart** is refused and names that Run.

## PROV-01 Locate a runtime

**Today** — In Settings → Providers each provider has a card. The switch **Enabled** is on by default. **Connection settings** holds the **Executable path** and, except for OpenCode, a home folder. An empty path lets Cubit search PATH and the usual install folders. Typed changes wait for **Save settings**. **Choose executable** and the home picker do not wait. They save your choice at once and drop every other unsaved change on that card. **Discover** looks again for the saved path and ignores a path you just typed. **Reset provider settings** saves the defaults immediately. Saving a new path, home or Enabled value stops that provider and empties its model list. Its models stay missing from pickers until you press **Refresh status and models**. · [Trace](evidence/settings.md#providersettingstsx)

**When it fails** — Cubit refuses a missing folder or file and says why, but it does not check that the file belongs to this provider. During an Agent Run no provider can be saved, even one the Run does not use. During a Conversation Turn, Enabled, path and home are locked for all providers. The message "Stop it before changing settings" does not name the blocking work. Closing Settings discards a typed provider change without asking. A disabled provider is not started, checked or offered. Cubit still looks up its path at startup and lists it in Usage as "Disabled." On Windows only `.exe` files work, with help for the npm launchers of Codex and OpenCode. [Card](../../src/renderer/src/components/settings/ProviderSettings.tsx), [drafts](../../src/renderer/src/components/settings/useProviderDrafts.ts), [pickers](../../src/main/providers/registerProviders.ts), [checks](../../src/main/providers/ProviderManager.ts) and [search order](../../src/main/providers/discovery.ts).

**Possible problem** — In the Claude Code card you type a configuration folder for your work account, then use **Choose executable** to pick `claude.exe`. The picked file is saved at once and the typed folder is lost without a message. After any saved change of path, folder or **Enabled**, the card says "Not checked" and Claude Code disappears from every model picker until you refresh it yourself.

**Option** — Treat path and home folder as one small form, as in [SET-02d](#set-02-save-or-reset-a-preference). Typing and picking change the form, **Apply connection** saves it, and Cubit checks the result right away. The trade-off is one more click after choosing a file.

**Your decision** — Approved PROV-01a to PROV-01i.

### PROV-01 recommendations for review

- **PROV-01a · Keep** — An empty path means Cubit finds the installation itself. Each provider keeps its own path and, except OpenCode, its own home folder. Typed edits survive switching between provider tabs.
- **PROV-01b · Change** — **Choose executable** and the home folder picker fill the field and wait for **Apply connection**, exactly like typing. Other edits in the card stay. Cancelling the file dialog changes nothing.
- **PROV-01c · Change** — After saving a path, home or **Enabled**, check the provider immediately. Show **Checking…**, then the result. Today it stays "Not checked" with no models.
- **PROV-01d · Change** — **Reset provider settings** asks first, as in SET-02i, then checks the provider. If the provider is working, PROV-02g applies. Today one click resets it and disconnects the provider.
- **PROV-01e · Change** — Show the installation in use directly under the path field, such as "Using `C:\Users\Anna\.local\bin\claude.exe`". Remove **Discover**. It ignores a path that is typed but not saved, and a normal check already searches.
- **PROV-01f · Explain** — When nothing is found, say "Claude Code was not found. Install it or choose `claude.exe`." Name the right provider and file. Today every provider gets advice about the Codex npm launcher.
- **PROV-01g · Explain** — If Cubit finds only a script such as `claude.cmd`, say "Cubit needs `claude.exe`, but found only `claude.cmd`." Do not report an installed tool as missing.
- **PROV-01h · Explain** — Beside a changed home folder say "Another folder can mean another account, settings and skills." After saving, show the plan and sign-in state found there.
- **PROV-01i · Verify** — Continue an existing Conversation after a home change. If its earlier session is in the old folder, name that cause. Do not start an empty session silently.

**Application work** — The file and folder pickers must return a path instead of saving it. A saved connection change needs a full check instead of a search.

**Still to verify** — Whether Cubit misses a proxy or `CLAUDE_CONFIG_DIR` that is set only in the system environment.

### PROV-01 examples to verify

1. Type a work folder for Claude Code, then choose `claude.exe`. Both values are in the form and nothing is saved yet. Choose **Apply connection**. Both are saved, one check runs, and the models return to the pickers without another click.
2. Type another home folder and close Settings. The question from [NAV-14](navigation.md#nav-14-leaving-a-draft) names it. After **Discard changes** the old folder is still saved and the provider was never stopped.
3. Enter a path that does not exist and save. The typed path stays in the field, the message names Claude Code, and the previous installation still works.

## PROV-02 Refresh and process ownership

**Today** — Cubit checks each enabled provider when it starts. A check finds the program, reads version, sign-in, models and limits, and starts the provider if needed. **Refresh status and models** does the same on request and also looks for a CLI update. **Start / connect** runs the same check without the update lookup. A new Turn reuses a good check for 15 minutes, then repeats it first. **Stop** ends the provider and all of its running Turns at once, without asking. Afterwards its models are not offered until you press Refresh or Start, or restart Cubit. During a Claude Code, Antigravity or OpenCode Turn the card wrongly says "Checking…" and Stop is called **Cancel**. Pressing it ends the Turn. · [Trace](../../src/main/providers/ProviderManager.ts)

**When it fails** — A successful Refresh does not disturb running work. A failed check stops the provider, and with it every Turn it was running. This can also happen when you start a second Conversation more than 15 minutes after the last check, or cancel that start. Stopped Codex, Claude Code and OpenCode Turns show as interrupted, Antigravity Turns as failed. **Cancel** does not cancel a CLI update that is installing. The card shows the last failure and its time, and keeps showing it after a later success. In unreleased code on `dev`, a failed check no longer stops a provider with a running Turn. [Manager](../../src/main/providers/ProviderManager.ts), [commands](../../src/main/providers/registerProviders.ts), [card](../../src/renderer/src/components/settings/ProviderSettings.tsx) and [process cleanup](../../src/main/providers/processTree.ts).

**Possible problem** — Claude Code is implementing "Detect first launch of the day". Its card says "Checking…" and offers **Cancel**. You assume a check is stuck and press it. That button stops the provider, so the agent's Turn ends too, without a question. If you only wanted another default model, saving fails with "Provider is busy. Stop it before changing settings.", even when the active Run belongs to another provider.

**Option** — Separate checking a provider from working with it, and ask before anything ends an agent's work. The trade-off is one confirmation when you do want to stop everything.

**Your decision** — Approved PROV-02a to PROV-02k. **Stop** asks first and names the affected work.

### PROV-02 recommendations for review

- **PROV-02a · Keep** — Cubit checks providers at startup. A new Turn reuses a successful check for 15 minutes and otherwise checks by itself. Nobody has to refresh before working.
- **PROV-02b · Change** — Replace **Refresh status and models** and **Start / connect** with one **Check again**. Both run the same check today. The refresh also looks for a CLI update, so the combined button keeps doing that.
- **PROV-02c · Change** — Show **Working** while an agent uses the provider and **Checking…** only during a check. Apply this to all four providers.
- **PROV-02d · Change** — **Cancel** appears only during a check and ends only that check. It never ends a Turn.
- **PROV-02e · Protect** — Before **Stop** ends work, ask "Stop Claude Code? It is working on “Detect first launch of the day” in Daily Briefing. Files changed so far are kept." Offer **Keep working**, preselected, and **Stop Claude Code**.
- **PROV-02f · Change** — Require an idle provider only for path, home and **Enabled**, and only when that same provider is working. A Run on Codex must not block the Claude Code card. Default models follow SET-06g.
- **PROV-02g · Recover** — When such a save must wait, name the work as in [RUN-05b](execution.md#run-05-capacity-and-duration) and offer **Go to Run**. Keep the edits and enable **Apply connection** when the work ends.
- **PROV-02h · Protect** — A failed or cancelled check must not end a Turn that is already running, or empty the model list while the check is still in progress.
- **PROV-02i · Explain** — When **Enabled** is switched off, say "Saved model choices stay, but cannot start until you enable Codex again." List the defaults in **Agents** that use it.
- **PROV-02j · Change** — Put **Stop** inside **Connection details**. Healthy providers need no visible process controls, in line with [FLOW-04](journeys.md#flow-04-pick-up-assigned-work).
- **PROV-02k · Change** — A message never waits for a usage reading. Check program and sign-in first, start the Turn, then read the limits. Today the first message after 15 minutes waits for both.

**Application work** — The provider state needs separate values for checking and working, with the names of the work. The code on `dev` already keeps a working process after a failed check. It also shows **Cancel** for a working Codex, so PROV-02c and PROV-02d become more important.

**Still to verify** — Whether a check notices a new account after `codex login` ran in a terminal.

### PROV-02 examples to verify

1. Start an Implementation Run with Claude Code and open its card. It says **Working**. Type a new home folder. **Apply connection** is disabled and names the Run. Change the Codex path meanwhile. It is saved and checked, and the Run continues.
2. Choose **Stop** in the same state, then **Keep working**. The Turn is still active. Repeat with **Stop Claude Code**. The Conversation shows an interrupted Turn, the worktree still has the edits, and other providers are unaffected.
3. Break the network and choose **Check again** while a Turn runs. The check fails with a reason. The Turn continues or fails for its own reason, and is not stopped by the check.
4. Wait 20 minutes, then send a message to Claude Code while its usage reading is slow. Verify that the answer starts before the reading ends.

## PROV-03 Codex and ChatGPT

**Today** — Cubit starts the Codex program on your computer and asks it for your account, models and limits. Normally it uses the login you made with `codex login`. Under **API key & authentication** you can choose **Import API key** and pick a text file that contains only the key. Cubit encrypts the key with your operating system, saves it, and leaves the file alone. While a key is saved, all Codex work uses it instead of your ChatGPT login. The card says "Stored with OS encryption" but does not mention that API use is billed separately. **Remove saved key** returns to the normal login. Models come from Codex itself, with its default model first. · [Trace](../../src/main/providers/codex/CodexProcess.ts)

**When it fails** — Importing or removing a key stops Codex immediately, including running Turns, and there is no warning. Codex then shows "Not checked", and its models are missing until you refresh. Cubit does not test the key when you import it. A wrong key shows up at the next check. A file with spaces, other text or a very short key is refused and nothing changes. Without secure storage, import is disabled and the card says why. The key is never written to Codex's own login file or shown in the app. The card has no **Sign in** button, so signing in happens in a terminal. [Codex connection](../../src/main/providers/codex/CodexProvider.ts), [requests](../../src/main/providers/codex/CodexProcess.ts), [models](../../src/main/providers/codex/codexModels.ts), [key storage](../../src/main/providers/ProviderStore.ts) and [import](../../src/main/providers/registerProviders.ts).

**Possible problem** — You have a ChatGPT plan but never used the Codex command line. The card says "Codex is not signed in. Run codex login for this Codex home" and offers only **Import API key**. You import a key, and the work is now billed per use instead of using your plan. Nothing on the card says so. Importing also stops Codex at once, even during a Turn.

**Option** — Offer the ChatGPT sign-in in Cubit and always show which of the two ways is active. The sign-in request already exists in Cubit, but no button uses it.

**Your decision** — Approved PROV-03a to PROV-03i. Sign-in opens the browser. An API key can be pasted or imported from a file.

### PROV-03 recommendations for review

- **PROV-03a · Keep** — Cubit uses the sign-in that Codex already has. An imported key is encrypted by the operating system, is never shown again, and does not replace the saved Codex login.
- **PROV-03b · Add** — When signed out, offer **Sign in with ChatGPT**. It opens the browser and shows "Finish signing in in your browser" with **Cancel**. Afterwards check automatically and show the plan.
- **PROV-03c · Recover** — If the browser is closed or nothing happens for five minutes, say "Sign-in did not finish" and offer **Try again**. Any earlier sign-in or saved key still works.
- **PROV-03d · Explain** — Show one line for the active way: "Signed in with ChatGPT · Plus" or "Using a saved API key. OpenAI bills this per use, not through your ChatGPT plan." Today the card says "Using your existing Codex login" even when signed out.
- **PROV-03e · Protect** — Test a new key before it replaces the current one. If OpenAI refuses it, keep the old key or login and say why. This is the rule from [TASK-01](tasks.md#task-01-account-scope). It needs one free request to OpenAI.
- **PROV-03f · Protect** — Importing or removing a key while Codex is working uses the question from PROV-02e. Today both stop Codex without asking.
- **PROV-03g · Change** — After **Remove saved key**, check at once and name what is used now: "Using your Codex login · Plus" or "Codex is signed out."
- **PROV-03h · Explain** — Say near the sign-in "This connects your plan. Chats from the ChatGPT app are not copied." Link to the import from [FLOW-01](journeys.md#flow-01-first-five-minutes) once it exists.
- **PROV-03i · Add** — Let the user paste the key into a password field, as for ClickUp. A text file with a secret then does not need to exist. The key passes once through the app window and is never shown again. Keep the file import too.

**Application work** — The sign-in request exists in the main process. Cubit does not yet react to its result.

**Still to verify** — How the browser sign-in behaves with a custom Codex home.

### PROV-03 examples to verify

1. Start signed out with a ChatGPT Plus account. Choose **Sign in with ChatGPT** and finish in the browser. The card shows the plan, models appear, and no key is saved in Cubit.
2. Import an invalid key while signed in through ChatGPT. The message says that OpenAI refused it. The saved state still has no key and the next Codex Turn uses the plan.
3. Remove a working key during a Codex Turn and choose **Keep working**. The key and the Turn are unchanged.

## PROV-04 Claude Code

**Today** — Cubit asks the Claude Code program for its version and whether you are signed in. If you are, the picker shows **Fable**, **Opus**, **Sonnet** and **Haiku**. This list is built into Cubit. It is not read from your account, so it looks the same on every plan. Claude Code itself decides which exact model a name means. All four also offer the same effort levels, from Low to Max, whether or not the model supports them. Each Turn starts its own Claude Code process, so nothing runs between Turns although the card may say "Running". A home folder set on the card applies to sign-in, limits and Turns. · [Trace](../../src/main/providers/claudeCode/ClaudeCodeProvider.ts)

**When it fails** — If you are signed out, the card says "Claude Code did not respond. Check the selected claude executable." Claude Code does answer, but with an error code, and Cubit then ignores the answer. The better hint, "Run claude auth login, then refresh.", exists and is not reached in that case. It also leaves out the home folder you set. A model or effort your account cannot use fails only when the Turn runs. If the version or sign-in command takes over 15 seconds, the whole provider becomes unavailable with "Claude Code did not respond". Cubit also switches off tools that need Claude's own terminal, such as its question and plan mode tools, and the card does not mention this. [Provider](../../src/main/providers/claudeCode/ClaudeCodeProvider.ts), [sign-in check](../../src/main/providers/claudeCode/claudeCodeStatus.ts), [model list and tools](../../src/main/providers/claudeCode/ClaudeCodeProcess.ts) and [environment](../../src/main/providers/discovery.ts).

**Possible problem** — Claude Code is installed but signed out. Cubit has a clear message for this, "Run claude auth login, then refresh". You see "Claude Code did not respond. Check the selected claude executable." instead, because Cubit treats every failed status command the same way. You then look for a broken installation. After a successful check all four models appear with the same five efforts, although Cubit never asked Claude Code which of them this account can use.

**Option** — Recognize a signed-out Claude Code reliably, sign in from Cubit, and describe the four names as what they are. The sign-in reuses the built-in terminal already used for GitHub.

**Your decision** — Approved PROV-04a to PROV-04g. Sign-in runs in the built-in terminal. PROV-04h is deferred.

### PROV-04 recommendations for review

- **PROV-04a · Keep** — Offer Fable, Opus, Sonnet and Haiku as names that follow the newest model of each family. Users do not have to change settings when a new version appears.
- **PROV-04b · Change** — Read the sign-in answer even when the status command ends with an error code. Show "Claude Code is signed out" with **Sign in**. Keep "did not respond" for a timeout or a program that does not start.
- **PROV-04c · Add** — **Sign in** runs `claude auth login` in the built-in terminal, with the same executable and configuration folder as the card. Follow [GH-01f to GH-01h](github.md#gh-01-sign-in) for success, failure and closing. Offer **Copy command** as a fallback.
- **PROV-04d · Explain** — On the Claude Code card say "Opus means the newest Opus your account can use." Do not mark the four names as tested.
- **PROV-04e · Recover** — If a Turn fails because the account cannot use a model, say so with the model name and offer **Choose another model**, as in [CHAT-02h](execution.md#chat-02-select-a-target). Never fall back to another model silently.
- **PROV-04f · Explain** — If Cubit passes an Anthropic key from your system environment to Claude Code, say "Uses `ANTHROPIC_API_KEY` from your system. This can be billed per use." Never show the value.
- **PROV-04g · Verify** — Confirm that every offered effort works with every name, Haiku included. Remove combinations that Claude Code refuses or ignores.
- **PROV-04h · Defer** — A list of Claude Code tools that Cubit switches off, such as plan mode and scheduled tasks. Explain it only where a user meets it.

**Application work** — PROV-04b must read the output of a status command that ended with an error. A test with an empty configuration folder returned exit code 1 together with a clear "not logged in" answer. PROV-04c needs a terminal profile like the one for GitHub.

**Still to verify** — PROV-04g, and what Claude Code reports for a model that the plan does not include.

### PROV-04 examples to verify

1. Sign out of Claude Code and choose **Check again**. The card says "Claude Code is signed out". Choose **Sign in**, finish in the browser, and the card shows the plan and four models without a restart.
2. Set a second configuration folder that is signed out while the default folder is signed in. The card reports the second folder as signed out. Signing in there does not change the default folder.
3. Rename `claude.exe` while Cubit runs and check again. The message says that Claude Code was not found, not that you are signed out.

## PROV-05 Antigravity

**Today** — Cubit starts Antigravity, signs in with what it finds, and opens a short test session to learn which models and thinking levels you have. The test session is closed again. If your system has a Gemini or Google API key set, Cubit uses that key. Otherwise it uses your Google login. The card does not say which one is active. The model list comes from Antigravity itself, unlike the fixed list for Claude Code. The thinking levels are the same for every model. Usage limits are read by a separate command, so a provider can work without showing any limits. Cubit needs Antigravity 1.5.1 or newer. · [Trace](../../src/main/providers/antigravity/AntigravityProvider.ts)

**When it fails** — If you are signed out, the card says "Run agy login in a terminal, then refresh." An old version gets a message that asks you to update. If sign-in works but no models are returned, the card still says "Available" next to "0 models" and offers no next step. A slow start can take a while: Cubit waits up to 90 seconds for the first answer, 25 for sign-in and 45 for the test session. You can press **Cancel** meanwhile. [Connection and test session](../../src/main/providers/antigravity/AntigravityProcess.ts), [provider](../../src/main/providers/antigravity/AntigravityProvider.ts) and [model list](../../src/main/providers/antigravity/antigravityProtocol.ts).

**Possible problem** — A signed-in Antigravity that returns no models is shown as "Available · 0 models", and its group is missing from the picker. During a slow start the card says only "Checking…", although Cubit allows up to 90 seconds for the first answer, 25 for sign-in and 45 for the model list. You cannot tell whether it is waiting for the network, for you or for Google.

**Option** — Name the step that is running and treat "no models" as a problem with its own message. No extra requests are needed.

**Your decision** — Approved PROV-05a to PROV-05h. Sign-in runs in the built-in terminal.

### PROV-05 recommendations for review

- **PROV-05a · Keep** — Take models and efforts from the installed Antigravity. Check with a temporary session that is closed again. Too old a version is refused with the version it needs.
- **PROV-05b · Change** — If sign-in works but no model is offered, show "Antigravity is signed in but offers no models" with **Check again**. Do not show **Available** or imply that the allowance is used up.
- **PROV-05c · Explain** — After five seconds replace "Checking…" with the current step: **Starting Antigravity**, **Signing in** or **Loading models**. Offer **Cancel** as in PROV-02d.
- **PROV-05d · Recover** — If a step takes too long, name it: "Antigravity started, but the model list did not arrive." Offer **Check again**. Keep the models from the last successful check visible as unavailable.
- **PROV-05e · Add** — When signed out, offer **Sign in** in the built-in terminal with the same installation and home folder, by the rules in PROV-04c.
- **PROV-05f · Change** — For an old version show **Update Antigravity** beside the message if Cubit can update this installation. Otherwise show the command. See [UPD-02](#upd-02-coding-clis).
- **PROV-05g · Explain** — If a Google or Gemini key from the system environment is used instead of a Google account, say so. This also explains why no usage limits appear.
- **PROV-05h · Verify** — Confirm the exact sign-in command, and that repeated checks leave no empty sessions in the Antigravity history.

**Application work** — PROV-05c needs the check to report its steps. PROV-05e needs a terminal profile.

**Still to verify** — Whether limits belong to the right account with a custom home folder.

### PROV-05 examples to verify

1. Use a test account that returns no models. The card shows the message from PROV-05b, the picker lists Antigravity as unavailable with the same reason, and Usage is not described as empty.
2. Delay the model list. After five seconds the card says **Loading models**. Choose **Cancel**. The check ends, no process stays behind, and the previous models return when the next check succeeds.

## PROV-06 OpenCode and local models

**Today** — Cubit starts OpenCode and shows the models that `opencode models` lists. This is also the way to use local models. You set up Ollama, LM Studio or another server in OpenCode, then press **Refresh status and models** in Cubit. Cubit has no field for a server address. Models appear under their technical names, such as `ollama/llama3`, and have no effort choice. The list is read from your home folder, so a model configured only inside one Project may be missing. OpenCode does not report subscription limits, so Usage says "This OpenCode account has no subscription limits." Cubit makes OpenCode ask before edits, commands, web access and files outside the workspace. · [Trace](../../src/main/providers/openCode/OpenCodeProvider.ts)

**When it fails** — If the list is empty, the card says "OpenCode has no models. Run opencode auth login, then refresh." and shows "Sign-in required". That advice does not help when the missing model is a local one. A listed local model can still fail on the first message, because Cubit does not check whether its server is running. Any other problem gives "OpenCode did not respond. Check the selected opencode executable." Cubit does not offer OpenCode updates. [Provider](../../src/main/providers/openCode/OpenCodeProvider.ts), [model list](../../src/main/providers/openCode/openCodeModels.ts) and [permissions](../../src/main/providers/discovery.ts).

**Possible problem** — You run a local model with Ollama and choose OpenCode in Cubit. The card says "OpenCode has no models. Run opencode auth login, then refresh." You have no account to sign in to. The local server has to be set up in OpenCode, which this message does not mention. If the server is set up but switched off, its models are still offered, and only the first message fails.

**Option** — Offer two clear ways forward, one for online accounts and one for local models, and say that Cubit shows what OpenCode lists. Testing every model would be slow and could cost money.

**Your decision** — Approved PROV-06a to PROV-06g.

### PROV-06 recommendations for review

- **PROV-06a · Keep** — Cubit lists the models that OpenCode reports. It does not contact local servers itself and hides the effort choice because OpenCode reports none.
- **PROV-06b · Change** — When the list is empty, say "OpenCode offers no models yet." Offer **Sign in to a provider**, which opens `opencode auth login` in the built-in terminal, and **Set up a local model**, which opens a short guide.
- **PROV-06c · Change** — Show `ollama/qwen3:8b` as **qwen3:8b** with **ollama** as smaller text. Search finds both parts. Keep the full name in the tooltip and in saved settings.
- **PROV-06d · Explain** — If a local model does not answer, say "OpenCode could not reach qwen3:8b. Is Ollama running?" when the source is known. Offer **Try again** and keep the message.
- **PROV-06e · Explain** — Say once in the card "Local and pay-per-use models have no limits that Cubit can read." Do not write "This OpenCode account has no subscription limits."
- **PROV-06f · Verify** — Add a model only in Daily Briefing's own `opencode.json`. Cubit asks for the list from your user folder, so that model is probably missing. If so, say that only models from your personal OpenCode setup appear.
- **PROV-06g · Verify** — Open the picker with several hundred models. Typing and arrow keys must stay quick. If not, group by source and start with those groups collapsed.

**Application work** — PROV-06b needs a terminal profile. PROV-06c changes only how names are shown.

**Still to verify** — Model names and errors of a real Ollama and LM Studio setup.

### PROV-06 examples to verify

1. Start with OpenCode installed and nothing configured. The card shows both ways forward. Add an Ollama model in OpenCode and choose **Check again**. **qwen3:8b · ollama** appears and one Conversation Turn completes.
2. Stop Ollama and send a message. The Conversation names the model that did not answer and keeps the message. Start Ollama and choose **Try again**. The message is sent once.

## PROV-07 Model picker

**Today** — The model button opens a list grouped by provider, with a search field. A check marks the current model. You can collapse a provider, and Cubit remembers that after a restart. Only providers that are enabled and passed their last check appear. The others are missing without an explanation. The search looks for your exact text in the model and provider name. "opus" works, "claude opus" finds nothing. Choosing another model also resets the effort to that model's default. If the model offers effort levels, a second control appears beside it. If your saved model is not available, the button says, for example, "opus · unavailable" and stays that way until you choose another model or the provider returns. · [Trace](evidence/modelTargets.md#modelpickertsx)

**What is confusing** — If your search matches a model in a collapsed group, you see only the provider name and a number, not the model. "No models found" appears both for a search without a match and when no provider is ready. There is no button to refresh or connect from here. The list shows no usage limits and does not say whether a model accepts your attachments. While an agent works the control is disabled without a reason. If a provider's saved default model disappears, a new Conversation uses the first model in that provider's list without telling you. [Picker](../../src/renderer/src/components/modelTargets/ModelPicker.tsx), [button and effort](../../src/renderer/src/components/modelTargets/ModelTargetSelect.tsx), [available models](../../src/shared/modelTargets.ts) and [default choice](../../src/main/providers/ProviderManager.ts).

**Possible problem** — You are about to start work on "Detect first launch of the day" and want to know whether Claude Code has enough left. The picker shows names only, so you close it, open Usage, compare, and return. If you mistype "opsu" you read "No models found". The same words appear when no agent is ready at all.

**Option** — Warn inside the picker when a provider is nearly or fully used up, and say what a model cannot do with this message. It uses readings that Cubit already has, so opening the picker stays instant. The trade-off is that you still open Usage to compare providers with enough left. This applies [FLOW-09](journeys.md#flow-09-choose-an-agent-under-quota-pressure). Unavailable providers, search in collapsed groups and the default model are already decided in [CHAT-02](execution.md#chat-02-select-a-target).

**Your decision** — Approved PROV-07a to PROV-07j. Limits appear in the picker only below 10% or when used up. PROV-07k is deferred.

### PROV-07 recommendations for review

- **PROV-07a · Keep** — Groups by provider with icon and model count, remembered open and closed groups, the check mark on the current model, and Escape to leave without a change. The button keeps showing the current model while you search.
- **PROV-07b · Add** — Show a limit in the group header only when the tightest one is below 10%, such as **8% left · weekly**. If the reading is older than ten minutes, write **8% left at 09:41**. Otherwise show nothing. All numbers stay in Usage.
- **PROV-07c · Explain** — At 0% show **Used up until 14:00**. The models stay selectable, because the reading may be old or extra usage may apply. Never choose another provider for the user.
- **PROV-07d · Explain** — If a limit applies to one model and carries exactly its name, show it on that model's row. Otherwise leave it in Usage. Do not guess the match.
- **PROV-07e · Explain** — When the message has an image and a model is known not to read images, show **No images** on its row. If the provider does not report this, show nothing. Sending follows [CHAT-05](execution.md#chat-05-attach).
- **PROV-07f · Change** — Use two empty states. After a search: "No models match “opsu”" with **Clear search**. Without any ready provider: "No agent is ready" with **Open Provider Settings**.
- **PROV-07g · Change** — Search also matches the technical model name, so a name copied from a log finds its row. Fuzzy matching follows the shared preference from [NAV-07](navigation.md#nav-07-search).
- **PROV-07h · Change** — Use this picker everywhere, also for **Default model** and the steps in **Agents** from SET-06. Today the default on a provider card is a different, plainer list.
- **PROV-07i · Protect** — Opening the picker starts no check and no usage read. If new data arrives while it is open, update text in place. Do not move rows, clear the search or change the highlighted model.
- **PROV-07j · Verify** — Arrow keys move through models. Tab reaches the group headers, and Enter opens or closes them. A screen reader hears provider, model, a low limit and any restriction. Test at the narrowest window width.
- **PROV-07k · Defer** — Favorite models as in T3 Code. Four groups with remembered state are enough until lists become long.

**Application work** — Usage readings must reach the picker with their time. Links to a provider card need the change in SET-01c.

### PROV-07 examples to verify

1. Claude Code has 8% left this week and 80% in its 5-hour window. The header shows **8% left · weekly**. Codex has 38% left and shows nothing. Choose Opus. The Conversation saves Claude Code and Opus, and no usage request was sent.
2. Attach a screenshot and open the picker. A model reported as text only shows **No images**. Remove the screenshot and the note disappears.
3. Search "opsu", choose **Clear search** and press Escape. The previous model is still saved and focus is back on the picker button.

## USE-01 Opening Usage

**Today** — The coins button at the bottom of the sidebar opens **Usage**. It lists all four providers with their remaining limits and the time of the last reading. Opening it asks each ready provider for new numbers, but nothing shows that this is happening. Old numbers stay visible until new ones arrive. **Refresh usage** does the same with a spinner. Providers answer one after another, so the list can change several times. A provider is skipped when it is disabled, not ready, being checked or updated, or when its limits changed less than 15 seconds ago. A normal running Turn does not block a reading. Codex and Claude Code also send new numbers while they work. · [Trace](evidence/settings.md#usagepaneltsx)

**When it fails** — If a reading fails and old numbers exist, Cubit keeps them and shows no error. You can only notice that the time did not change. The time has no seconds, so a successful refresh in the same minute looks the same as a skipped one. All readings end after 20 seconds at the latest. The panel opens upward and grows with its content, so its title and the refresh button move whenever rows appear or disappear. Limits are not saved. After a restart the list is empty until the first check is done. [Panel](../../src/renderer/src/components/settings/UsagePanel.tsx), [button](../../src/renderer/src/components/sidebar/SidebarFooter.tsx), [reading rules](../../src/main/providers/ProviderManager.ts) and [stored values](../../src/main/providers/providerAllowances.ts).

**Possible problem** — You open Usage before starting the Daily Briefing work. Claude Code shows four bars, they collapse into one line of text, and seconds later they return and push the other providers down. Cubit deletes the old reading before every full check, and opening any Conversation starts such a check for all four providers. Claude Code suffers most, because each read starts its command line with all hooks and MCP servers. That took 5 to 6 seconds in a test. If a read fails while old bars are visible, nothing tells you.

**Option** — Keep the last good reading on screen with its time until a new one replaces it. A failure adds one short reason and one action, and never removes numbers. T3 Code's source describes the same rule for failed reads. The trade-off is that you sometimes see an old value, so its age must be clear.

**Related Inbox decision** — Keep on-demand Usage available. The [Daily briefing](navigation.md#nav-08u--daily-briefing) adds yesterday, today and historical trends across providers.

**Your decision** — Approved USE-01a to USE-01j. The last reading survives a restart with its day and time. USE-01k is deferred.

### USE-01 recommendations for review

- **USE-01a · Keep** — The **Usage** button opens a small panel above the sidebar footer, reads all ready providers at once and needs no account outside the providers. Reading usage sends no message to a model.
- **USE-01b · Protect** — A reading is replaced only by a newer successful one. A timeout, an empty answer, a provider check, **Stop** or a sign-out leaves it visible with its time. This rule covers all providers, the panel, the cards and the picker.
- **USE-01c · Protect** — Remove a reading when it may belong to someone else: after a different home folder, a new or removed API key, or a different account. Then show "No reading for this account yet".
- **USE-01d · Change** — Keep the panel at one height while it is open and scroll inside it. Providers stay in a fixed order. Bars change in place. Before the first ever reading, show two grey placeholder rows per provider.
- **USE-01e · Change** — Give every provider one status line in a fixed place: **Read 09:41**, **Reading…** or a reason with one action, such as "Could not read Claude Code. Showing 09:41." and **Try again**. Exact reasons are in USE-02 to USE-04.
- **USE-01f · Change** — Show **Reading…** on opening too, not only after **Refresh usage**. The button turns but keeps its size and focus. Pressing it during a read joins that read and does not start a second one.
- **USE-01g · Recover** — If a provider is not checked or failed its last check, **Refresh usage** checks it again. Today the button skips it, so "Not checked yet." stays forever. Disabled providers stay skipped.
- **USE-01h · Change** — Leave out disabled providers. List enabled providers without limits in one last line: "No limits to show: OpenCode".
- **USE-01i · Add** — Keep the last reading per account after a restart and show its day and time. Use the stored readings already planned for the [Daily briefing](navigation.md#nav-08u--daily-briefing), not a second store.
- **USE-01j · Verify** — After a manual refresh, announce one result, such as "Usage updated. Claude Code could not be read." Automatic updates are silent and never move focus or the scroll position. Escape returns focus to **Usage**.
- **USE-01k · Defer** — Put a small warning icon on the **Usage** button when a limit of a provider used by your defaults is used up. Its tooltip names the provider and the reset time.

**Application work** — The reading must stay when a check starts, fails or stops, and it needs a typed reason. All callers must share one read per provider. Codex and Claude Code give Cubit no account name today, so key the reading by provider, home folder and type of sign-in, and drop it when one of them changes.

**Still to verify** — A recording of the panel before and after the change.

### USE-01 examples to verify

1. Read all providers at 09:41. Open a Conversation at 10:05 and open Usage at once. The 09:41 bars are visible with **Reading…**. The new values replace them in the same rows and no provider moves.
2. Make the Claude Code read time out. Its bars keep the 09:41 values, the line says "Could not read Claude Code. Showing 09:41." and Codex shows the new time. The saved Claude Code reading is still the one from 09:41.
3. Open Usage in two windows and press **Refresh usage** in both. One Claude Code process starts and both windows show the same result.
4. Change the Codex home to another account. The old percentages disappear and are not shown under the new account.

## USE-02 Codex limits

**Today** — Codex reports its limits when Cubit asks and also while a Codex Turn runs. The main limits appear as **5h limit** and **Weekly limit**, or by the length Codex reports. If Codex has separate limits for some models, each gets its own rows with a technical name in front, for example "group-name · Weekly limit". These limits are independent and should not be added together. The panel shows one "Updated" time for all of them. While Codex works, one new number also renews that time for rows that did not change. Credits and a personal monthly credit limit are not shown, even if Codex reports them. · [Trace](../../src/main/providers/providerAllowances.ts)

**When it fails** — Reading needs the running Codex program and may take five seconds. After **Stop** the rows disappear and Usage says "Not checked yet." If a reading fails, earlier rows stay without a warning. Without earlier rows you see "Allowance information is unavailable for this account or provider version." It does not say whether the cause was an API key, an old version or a timeout. A message from a running Turn can also add or remove a row, which changes the height of the panel. Cubit accepts each such message as the newest value, even if it repeats an older one. [Request](../../src/main/providers/codex/CodexProcess.ts), [merging](../../src/main/providers/allowance.ts), [time and failures](../../src/main/providers/providerAllowances.ts) and [row names](../../src/renderer/src/components/settings/usageWindows.ts).

**Possible problem** — Usage says 62% left for Codex after a fresh read. During a Turn, Codex repeats limits it remembered from earlier, and the bar goes back to 70% with a newer time beside it. Cubit accepts every message as new. A second group named after an internal ID can also look like extra allowance on top of the first.

**Option** — Accept a live message only when it brings a changed value, as T3 Code does, and label groups so that nobody adds them up. The remaining rules come from USE-01.

**Your decision** — Approved USE-02a to USE-02f. USE-02g is deferred.

### USE-02 recommendations for review

- **USE-02a · Keep** — Read limits through the Codex connection that is already open. This is fast and starts nothing new. Live values during a Turn keep the bars current.
- **USE-02b · Protect** — Ignore a live value that only repeats the previous live value. Update the time only for a changed window, and never let a message for one group make the other groups look new.
- **USE-02c · Explain** — Put the general Codex limit first without a prefix. Show other groups under "Separate limits" with their readable name where Codex sends one. Never sum them.
- **USE-02d · Explain** — With a saved API key say "Using an API key. OpenAI bills per use, so there is no plan limit." This is not an error and has no **Try again**.
- **USE-02e · Change** — On plans where Codex reports one monthly window, call it **Monthly limit** even if the length is missing. Today a missing length is shown as **5h limit**.
- **USE-02f · Recover** — Reasons and actions: signed out with **Sign in**, Codex not running with **Check again**, no answer with **Try again**.
- **USE-02g · Defer** — Reset credits and a personal monthly credit limit. T3 Code shows both. Spending a reset credit changes the account and needs its own confirmation.

**Application work** — Each group of limits needs its own time.

**Still to verify** — Whether Codex sends readable group names and repeats old values.

### USE-02 examples to verify

1. Read 62% left, then receive a live message that repeats an older 70%. The bar and its time stay at 62%. A live message with 61% changes the bar and the time.
2. Switch from the ChatGPT login to an API key. The old bars disappear, the API key line appears, and no retry is offered.

## USE-03 Claude limits

**Today** — For each reading, Cubit starts Claude Code for a moment, asks for the limits and closes it. This does not send a message to a model and creates no Conversation. You can see a **5h limit**, a **Weekly limit**, weekly limits for single models and **Extra usage**. Extra usage is money you may spend beyond your plan, shown only as a percentage and labelled "Monthly limit". While a Claude Code Turn runs, it can also send new 5-hour and weekly numbers. Model limits and extra usage are not part of those messages. The panel still shows a new "Updated" time for all rows, and for 15 seconds after such a message Refresh does nothing. · [Trace](../../src/main/providers/claudeCode/claudeCodeUsage.ts)

**When it fails** — Claude Code has 15 seconds to start and answer. In a test on one computer it needed 5 to 6 seconds, because it first ran the personal session hooks and started the MCP servers. If it is slower or prints one line Cubit cannot read, the reading fails. Cubit keeps old rows and does not tell you. An empty answer erases the rows and says "This Claude Code account has no subscription limits.", even on a Max plan with a temporary problem. The regular check, which also runs before a Turn once 15 minutes have passed, first clears the rows and then reads again. If that reading fails, the rows are gone. This makes the panel shrink and grow. [Reading](../../src/main/providers/claudeCode/claudeCodeUsage.ts), [check](../../src/main/providers/ProviderManager.ts), [saved values](../../src/main/providers/providerAllowances.ts) and [live messages](../../src/main/providers/claudeCode/ClaudeCodeTurn.ts).

**Possible problem** — On a Max plan you see a 5-hour limit, a weekly limit, one for Fable and "Extra usage · Monthly limit". One read comes back without numbers and the panel says "This Claude Code account has no subscription limits." That is false, and it removes the earlier bars. A live update after such a loss restores only two of the four rows, so the panel jumps again on the next read. "Extra usage" is a spending budget, but it looks like one more allowance.

**Option** — Separate three answers: this account has no limits, there was no answer this time, and the read failed. Only the first may remove rows. Keep the same request, but start it without personal hooks and MCP servers, as T3 Code does.

**Your decision** — Approved USE-03a to USE-03i. Usage is read without personal hooks and MCP servers, as in T3 Code.

### USE-03 recommendations for review

- **USE-03a · Keep** — Ask Claude Code for usage without starting a Turn. It costs no tokens and shows the 5-hour, weekly and per-model limits and extra usage.
- **USE-03b · Change** — Say "This account has no plan limits" only when Claude Code states that limits do not apply. If it says that limits exist but sends no numbers, treat it as a failed read under USE-01b.
- **USE-03c · Protect** — A live update changes only the rows it contains. It never removes the Fable or extra usage row, and it does not make them look freshly read or cause the next refresh to be skipped.
- **USE-03d · Change** — If one value has an unexpected form, skip that row and use the rest. Today an unexpected 5-hour or weekly value makes Cubit wait the full 15 seconds and then lose the whole read.
- **USE-03e · Protect** — Run one Claude Code usage read at a time. Opening Usage, a refresh and a provider check share it. Always end its process, also after a timeout.
- **USE-03f · Recover** — Reasons and actions: "Claude Code did not answer in 15 seconds" with **Try again**, signed out with **Sign in**, and usage not supported by this version with **Update**. Today every failure has the same general sentence.
- **USE-03g · Explain** — Show extra usage last, below a divider, as **Extra usage budget · 40% spent**. Explain in its tooltip "Paid use after your plan limits." Do not call it a limit or show it as percent left.
- **USE-03h · Change** — Read usage without personal hooks, MCP servers and the scan of local chat history. In a test this took 0.2 to 0.3 seconds instead of 5.8 and returned the same limits. Today every read also runs your session hooks, whatever they do.
- **USE-03i · Verify** — Repeat the measurement during a Turn, on macOS, with a custom home folder and with MCP servers managed by an administrator. T3 Code omits its MCP option in that last case.

**Application work** — USE-03h changes only the start options of the read. Each group of limits needs its own time.

**Still to verify** — USE-03i. The measurement comes from one computer with three session hooks and several MCP servers, two of them not reachable. Other setups will gain less.

### USE-03 examples to verify

1. Show four Claude Code rows, then return an answer without numbers. All four rows stay with their old time and **Try again** appears. The next good read updates them in place.
2. During a Claude Code Turn, receive a live 5-hour value. Only that bar changes. The Fable row keeps its value and age, and **Refresh usage** still reads it.
3. Sign in with an API key only. The panel says that this account has no plan limits, without bars or a retry.
4. Configure one MCP server that never answers and a session hook that writes a file. Refresh usage. Verify that the limits arrive quickly, the server was not started and the file was not written.

## USE-04 Antigravity limits

**Today** — Cubit runs `agy usage --json` and turns the reported remaining share into a percentage. It knows a 5-hour and a weekly window. If Antigravity reports several groups, such as one for Gemini and one for other models, each row starts with the group's name. With only one group the name is left out. Cubit keeps at most two windows per group. If Antigravity reports a window Cubit does not know, it still appears as **5h limit** or **Weekly limit**, depending on its position. Antigravity sends no new limits while it works, so the numbers change only when you open or refresh Usage, or when Cubit checks the provider. · [Trace](../../src/main/providers/antigravity/antigravityUsage.ts)

**When it fails** — An old Antigravity version, a missing sign-in, unreadable output and an account without limits all show the same sentence: "This Antigravity account has no subscription limits." Earlier rows are removed in each of these cases. Reading limits needs a newer version than using Antigravity itself. The source names 1.5.22 for limits and 1.5.1 for work, but the message does not mention an update. A reading may take 20 seconds. If it runs out of time while you refresh Usage, old rows can stay without a visible error. [Reading and mapping](../../src/main/providers/antigravity/antigravityUsage.ts), [failure text](../../src/main/providers/providerAllowances.ts) and [row names](../../src/renderer/src/components/settings/usageWindows.ts).

**Possible problem** — Antigravity works in Cubit from version 1.5.1, but its usage command needs 1.5.22. With 1.5.10 you can run an agent, yet Usage says "This Antigravity account has no subscription limits." The same sentence appears when the sign-in has expired or the answer cannot be read. You wait for limits that an update would have shown.

**Option** — Keep the cause that Cubit already sees and offer the matching step. T3 Code uses separate messages for an old version, a missing sign-in and a failed read.

**Your decision** — Approved USE-04a to USE-04g.

### USE-04 recommendations for review

- **USE-04a · Keep** — Read limits with the Antigravity command `usage --json` and show each model family, such as Gemini and Claude/GPT, with its own 5-hour and weekly rows.
- **USE-04b · Recover** — Reasons and actions: "Update Antigravity to 1.5.22 or newer to see limits" with **Update**, "Sign in to see limits" with **Sign in**, and a failed read with **Try again**.
- **USE-04c · Protect** — Treat an answer that is empty, unreadable or not successful as a failed read under USE-01b. Also show a reason after the 20-second limit. Today that case leaves no message at all.
- **USE-04d · Change** — Keep the family name even when only one family is reported. A bar called "5h limit" that covers only Gemini is misleading.
- **USE-04e · Change** — Show every reported window. Name an unknown one as Antigravity names it. Today a third window in a family is dropped and an unknown one is called "5h limit".
- **USE-04f · Explain** — If a managed Google account reports no numbers, say "Google does not report limits for this account. Ask your administrator."
- **USE-04g · Verify** — With a custom home folder, confirm that the usage command reads the same account as the agent. Cubit passes that folder in two different ways.

**Application work** — The adapter must pass on the reason instead of an empty result.

**Still to verify** — The exact answers of old, signed-out and managed Antigravity installations.

### USE-04 examples to verify

1. Use Antigravity 1.5.10. The agent is available and Usage offers **Update**. After the update the bars appear without a restart.
2. Let the Google sign-in expire after a good reading. The old bars stay with their time, and the line offers **Sign in**.
3. Return only a Gemini family with a daily window. The row is called "Gemini" with the name Antigravity gave the window, not "5h limit".

## USE-05 Read the bar

**Today** — Each bar shows what is left, not what you used. A full bar means nothing is used yet. Beside it you see, for example, "62% left", and below it "38% used" with the reset date and time of your computer. Pointing at the bar shows both percentages. The name comes from the length of the window: **5h limit**, **Weekly limit**, **Monthly limit** or a number of days, hours or minutes. If the provider does not send a length, Cubit assumes 5 hours for the first window and a week for the second, and does not mark this as a guess. The bar has the same neutral color at 90% and at 2%. · [Trace](evidence/settings.md#usagelimittsx)

**What can mislead** — After a failed refresh the old bar stays and looks current. Only the small time beside the provider name tells you. After a reset time has passed, the old percentage remains until the next reading. The provider card in Settings shows the same bars without any reading time. Percentages are not rounded, so a value with decimals can appear as "35.900000000000006% left" and push the row onto a second line. If rows change on the provider card, the buttons below them move. A provider without data never appears as 0%. It shows a sentence instead. [Bar](../../src/renderer/src/components/settings/UsageLimit.tsx), [names](../../src/renderer/src/components/settings/usageWindows.ts), [panel](../../src/renderer/src/components/settings/UsagePanel.tsx) and [provider card](../../src/renderer/src/components/settings/ProviderSettings.tsx).

**Possible problem** — It is 14:20 and Claude Code shows "0% left · Resets 14:00". The reading is from 13:50, so the limit has probably reset, but the empty bar says the opposite. Elsewhere the same number appears three times, as left, used and both in a tooltip, while the age of the reading is missing from the provider card.

**Option** — One row design for the panel, the provider cards and the [Daily briefing](navigation.md#nav-08u--daily-briefing): name, percent left, bar and reset. Never show a percentage for a window that has already ended.

**Related Inbox decision** — Use the same limit labels and remaining percentages in the [Daily briefing](navigation.md#nav-08u--daily-briefing). Mark stale data, history gaps and resets before comparing periods.

**Your decision** — Approved USE-05a to USE-05h. USE-05i is deferred.

### USE-05 recommendations for review

- **USE-05a · Keep** — The bar shows what is left and shrinks as you work. The number is always written beside it, so color is never the only sign. Missing data is never shown as 0%.
- **USE-05b · Change** — Write one line under the bar: "Resets in 2 h 10 min". Put the exact local date, time and time zone in the tooltip, reachable by keyboard. Remove the repeated used percentage from the tooltip.
- **USE-05c · Change** — When the reset time has passed since the reading, replace the percentage with "Reset at 14:00 · not read since", show an empty outline and offer the refresh. Do not assume 100%.
- **USE-05d · Explain** — Always show **Read 09:41** for each provider, also on the provider card. After ten minutes mark it **Read 25 min ago**. If rows differ because of a live update, show the oldest time.
- **USE-05e · Change** — Round every source to whole percentages. Show **Less than 1% left** until the limit is really used up, then **Used up**. Use the theme's warning style below 10%, together with the text.
- **USE-05f · Explain** — If a provider does not report the length of a window, call it **Limit (length not reported)**. Do not infer "5h" or "Weekly" from its position. USE-02e is the one known exception.
- **USE-05g · Explain** — Show the plan beside the provider name when it is reported, such as "Claude Code · Max". Do not calculate remaining messages from a percentage.
- **USE-05h · Protect** — Recalculate "Resets in" and the age when the panel opens and once a minute. Only that text may change. No row moves and nothing is announced.
- **USE-05i · Defer** — T3 Code's mark that shows whether you use the allowance faster than time passes. It needs a known window length and reset, and is best designed with the Daily briefing trends.

**Application work** — One row component for the panel, the provider card and the Daily briefing.

**Still to verify** — Whether providers really send values with decimals.

### USE-05 examples to verify

1. Read a 5-hour limit at 13:50 with 0% left and a reset at 14:00. Look again at 14:20 without a new read. The row says "Reset at 14:00 · not read since". The saved reading is unchanged.
2. Test 0%, 0.4%, 9%, 100%, an unknown length and a missing reset. The labels are **Used up**, **Less than 1% left**, **9% left** with warning style, **100% left**, **Limit (length not reported)** and "Reset time not reported".
3. Open the same reading in Usage, in the provider card and in the Daily briefing. Percentage, reset and reading time match.

## UPD-01 Cubit itself

**Today** — An installed Cubit looks for a new version on GitHub when it starts and every four hours. It downloads a new version by itself. **Settings → Updates** shows the progress and then "v… is ready. Restart Cubit to install it." An icon also appears in the sidebar. **Restart to update** closes Cubit properly, installs without questions and opens it again. If you ignore it, the update is installed the next time you quit Cubit, and Cubit does not open again by itself. Nothing on screen says this. You cannot switch off automatic downloads. Development builds say "Updates are available in installed builds only." · [Trace](../../src/main/updates/AppUpdater.ts)

**What happens to running work** — If a Run is active, Cubit asks first, with **Keep working** and **Stop Run and close**. The question always says "Implementation Run", also for planning and review. A normal answer in a Conversation and commands in a terminal are stopped without a question. Partial Run activity is saved. **Keep working** only postpones the update until the next quit. A failed check or download shows "Update check failed: Could not update Cubit. Check your internet connection and try again.", and **Check for updates** tries again. [Updater](../../src/main/updates/AppUpdater.ts), [closing order](../../src/main/AppLifecycle.ts), [question before closing](../../src/main/index.ts) and [Updates tab](../../src/renderer/src/components/settings/UpdatesContent.tsx).

**Possible problem** — Cubit downloaded an update and an arrow appears in the sidebar. Codex is answering in a Daily Briefing chat. You click the arrow and Cubit restarts at once. The answer is cut off and the terminals close. Cubit asks only when a governed Run is active, and then offers just **Keep working** or **Stop Run and close**. You cannot say "after this".

**Option** — Never interrupt work without naming it, and offer to restart when it is finished. The trade-off is that an update may wait for hours, for example while an agent waits for your permission.

**Your decision** — Approved UPD-01a to UPD-01j. Cubit offers **Restart when finished** and counts down 60 seconds. The later decision in [CMP-11](comparison.md#cmp-11-restart-while-agents-work) replaces **Stop work and restart now** with **Restart now and continue afterwards**.

### UPD-01 recommendations for review

- **UPD-01a · Keep** — Check at start and every four hours, download in the background and show a small button in the sidebar only when an update is ready. Never restart on its own and never open a dialog for a new version.
- **UPD-01b · Keep** — With no active work, no open terminal and no unsaved edit, **Restart to update** restarts at once, as today. Windows and drafts come back as decided in [NAV-13](navigation.md#nav-13-floating-windows) and [NAV-14](navigation.md#nav-14-leaving-a-draft).
- **UPD-01c · Protect** — If anything is working, list it first: "“Detect first launch of the day” is being implemented. 1 chat is answering. 2 terminals are open." Offer **Restart when finished** (default), **Restart now and continue afterwards** and **Later**. Say which work waits for an answer and will not continue by itself, and that terminals end. The same list appears when quitting Cubit, with the choices of [CHAT-11c](execution.md#chat-11-stop-retry-and-quit).
- **UPD-01d · Add** — After **Restart when finished** show "Restarts after 2 tasks" on the sidebar button, with **Cancel**. New work may still start and is waited for too. An agent that waits for your answer counts as working and is named.
- **UPD-01e · Protect** — When all work has ended, count down 60 seconds with **Restart now** and **Not now**. Pause while someone types, a dialog is open or an edit is unsaved. List open terminals again. Without a choice of **Restart when finished** this never happens.
- **UPD-01f · Explain** — Under **Later** say "Installs when you close Cubit." This already happens today without being mentioned. After a normal close Cubit stays closed and the next start uses the new version.
- **UPD-01g · Explain** — Always show both versions: "Installed: 0.3.8. Ready: 0.3.9." Link to **What's new** on GitHub. After the restart show "Updated to 0.3.9" once.
- **UPD-01h · Recover** — Separate "Could not check", "Download failed" and "Could not install 0.3.9", each with **Try again**. Mention the internet only when Cubit was offline. If installing fails again, offer **Download from GitHub**. Work and data stay as they were.
- **UPD-01i · Change** — Keep checking while an update waits and offer only the newest version. Today a waiting 0.3.9 hides 0.3.10 until after the restart, so you restart twice.
- **UPD-01j · Explain** — In a development build say "This copy of Cubit does not update itself." Today "Updates are available in installed builds only" sounds as if an update were waiting.

**Application work** — Cubit needs one list of active work: Runs, chat answers, terminals and permission requests. The waiting state belongs to the main process, so that all windows share it. A failed download probably creates a diagnostic report and should not.

**Still to verify** — Installing on macOS and Linux, and what happens if the installer cannot start.

### UPD-01 examples to verify

1. With an update ready, let a chat answer and choose the sidebar button. Verify the list names the chat. Choose **Later** and verify the answer continues and nothing restarts.
2. Choose **Restart when finished** with one Run in each of two Projects. Finish one and start another. Verify Cubit waits for both, counts down, and restarts once with the new version and all windows.
3. Begin typing a message during the countdown. Verify it pauses, the draft survives the restart and **Not now** ends the waiting state in both windows.
4. Disconnect the network during a download. Verify "Download failed" with **Try again**, and that the installed version keeps working.

## UPD-02 Coding CLIs

**Today** — **Settings → Updates** lists the coding agents you enabled, with the installed version, a newer version if Cubit found one, and the exact command. Cubit looks after startup, every 12 hours and after **Refresh status and models**. The command depends on how the CLI was installed: `claude update`, `agy update`, or `npm`, `pnpm` or `bun` for Codex and Claude Code packages. **Update** stops that provider, runs the command for up to five minutes, then connects again and reads version, sign-in and models. **Update all** does this for all outdated agents at the same time. A Conversation message sent during an update waits for it. The CLI is updated for your whole computer, not only for Cubit. · [Trace](evidence/settings.md#updatescontenttsx)

**When it does not update** — The page says updates "wait until no Run or Conversation Turn is active". They do not wait. Cubit refuses and stores "Finish the active Run or Conversation Turn before updating." You must press **Update** again. "Up to date" also appears for OpenCode, Homebrew installations, a missing CLI and a failed lookup, none of which were compared. A failed update says "Update failed. Run the update command in a terminal, then refresh." and gives no reason. **Cancel** on the provider card does not stop a running installation, and quitting Cubit waits for it. [Commands and lookup](../../src/main/providers/ProviderUpdates.ts), [update sequence](../../src/main/providers/ProviderManager.ts), [Updates tab](../../src/renderer/src/components/settings/UpdatesContent.tsx) and [schedule](../../src/main/providers/registerProviders.ts).

**Possible problem** — **Updates** says OpenCode is **Up to date**, although Cubit never checks it. The same words appear when you were offline or when Cubit does not know how Codex was installed. You choose **Update all** while "Detect first launch of the day" is implemented. Nothing seems to happen, or an older error appears below the row.

**Option** — Say "Up to date" only after a real check, and give each update its own visible result. The trade-off is a longer list with less reassuring words.

**Your decision** — Approved UPD-02a to UPD-02i. UPD-02j is deferred.

### UPD-02 recommendations for review

- **UPD-02a · Keep** — Update each CLI the way it was installed, show the exact command, wait until no Run or chat answer is active and check the provider again afterwards. Never install without your choice.
- **UPD-02b · Change** — Use four results: **Up to date** with the time of the check, **Update to 0.52.0**, **Could not check** with **Try again**, and **Update this one yourself**. OpenCode always shows the last one, with a link to its instructions.
- **UPD-02c · Add** — Let one **Check for updates** at the top cover Cubit and all coding agents. Show progress and the time of the last check. Today a CLI is checked again only every 12 hours or from its provider card.
- **UPD-02d · Explain** — Show installed and new version, folder and command in each row. Add "Also changes `codex` in your own terminal and other apps." This replaces an extra confirmation dialog.
- **UPD-02e · Change** — Run **Update all** one after another and show "Updating Codex, 1 of 2". A failure does not stop the next one. Two package updates at the same time could write to the same folder.
- **UPD-02f · Explain** — If work is active, say so in the row before anyone clicks: "Waits for “Detect first launch of the day”" with **Go to Run** and **Update when finished**. This uses the same waiting rule as [UPD-01](#upd-01-cubit-itself). If a restart of Cubit is waiting too, the CLIs come first.
- **UPD-02g · Verify** — After an update read the version again. If it did not change, say "Still 0.50.1. The update may have gone to another installation" and show the folder Cubit uses. Today Cubit says "Up to date" when the command ends without an error.
- **UPD-02h · Recover** — If an update fails, show the reason in this row, **Try again** and **Copy command**. If the CLI is open elsewhere, suggest closing it. Do not offer **Cancel** during the installation, because Cubit can only wait for it to end or time out after five minutes.
- **UPD-02i · Protect** — After an update reload the models. If a saved model is gone, keep the choice and mark it unavailable, as in [CHAT-02h](execution.md#chat-02-select-a-target).
- **UPD-02j · Defer** — **Update coding agents automatically when no agent is working**, as T3 Code offers. Off by default, because it changes programs you also use outside Cubit.

**Application work** — Each check needs a result with a reason. **Update when finished** needs a queue. [Provider Settings](../provider-settings.md) promises today that updates wait, but the code refuses them.

**Still to verify** — Whether `agy update` works while Cubit switches off its automatic update, and whether `npm` works behind a company proxy.

### UPD-02 examples to verify

1. Update Codex from 0.50.1. Verify the row shows progress, the new version was read from the CLI, the model list was reloaded and an existing Codex chat still works.
2. Go offline and check. Verify no row claims **Up to date** without a time. Go online, choose **Try again** and verify the result.
3. Choose **Update all** with Codex and Claude Code outdated and make the Codex update fail. Verify Claude Code is still updated, only Codex shows an error and a second window shows the same.
4. Choose **Update when finished** during a Run in one window and **Update** in another. Verify exactly one installation runs after the Run ends.
