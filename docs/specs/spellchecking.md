# App-wide spellchecking

## Agreed behavior

- Underline misspellings and offer corrections in the context menu. Replace text only when the user selects a suggestion; never silently change text while typing.
- Enable spelling support for natural-language titles, names, descriptions, prompts, comments, and search queries.
- Exclude paths, URLs, identifiers, credentials, commands, and code.
- Follow system language preferences, enabling multiple supported dictionaries on Windows/Linux where possible. Keep native language detection on macOS.
- Include correction suggestions, standard editing actions, and Add to dictionary.
- Render the context menu with Mantine and existing theme colors, matching the app's menus, including hover, disabled, and keyboard states.
- Include editable text in the embedded workspace browser, respecting each website's spelling settings and field types.
- Preserve the embedded browser's temporary session. Disable Add to dictionary there because Electron requires a persistent session to save custom words; correction suggestions remain available.

## Implementation and verification

1. Enable spelling consistently in shared text controls and the rich-text editor; audit fields and exclude constrained inputs and code.
2. Configure supported dictionaries from system language preferences and deliver correction/editing menus to the trusted renderer for all app windows and embedded browser contents. Actions remain bound to the originating contents in the main process.
3. Verify language selection, correction replacement, dictionary action availability, and natural-text versus constrained fields with focused checks. Run relevant type checks and explicitly format every changed file.

## Verification

- Focused unit checks cover language matching, menu suggestions and replacement, dictionary availability, editing actions, closed/navigated contents, stale menus, owning windows, and preload validation.
- An Electron integration check verifies theme colors, keyboard navigation, actual correction replacement in an app input and embedded browser, exclusions for repository paths and rich-editor code, and the spelling-enabled Conversation rename dialog.
- Windows can supply corrections while reporting `spellcheckEnabled: false`; menu availability follows the native misspelled word instead of that flag.
- Opening a renderer menu clears Chromium's misspelling marker. Preserve the original field and selection and use the native text insertion command to apply the chosen correction; dismiss actions if the original app field has disappeared or changed.
