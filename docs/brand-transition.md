# Transition to Cubit

Cubit replaces the pre-alpha AI Agile application. It does not discover or migrate the old
application data automatically. Make this transition with both applications closed and no active
Runs. Back up the complete old data directory and every repository with an app-managed worktree
before changing anything. Do not run `pnpm state:nuke` during migration.

## Data locations

The old directory was named `ai-agile` (some development sessions used `Electron`). The new
directory is always named `cubit`:

| Platform | Parent directory                              |
| -------- | --------------------------------------------- |
| Windows  | `%APPDATA%`                                   |
| macOS    | `~/Library/Application Support`               |
| Linux    | `$XDG_CONFIG_HOME`, or `~/.config` when unset |

An explicit `--user-data-dir` still overrides the default. The application's Settings JSON tab
shows the actual `settings.json` path, which can help identify the directory before shutting down.

## Start fresh

For these pre-alpha installations, the simplest transition is to keep the old data backup, install
Cubit, and recreate Projects and preferences. Existing repositories remain on disk. Save or commit
valuable changes from old worktrees first; starting fresh does not import Work Items, Conversations,
attachments, or app-managed worktrees. Remove the old installation and shortcuts once satisfied.

## Keep existing state manually

1. Copy the complete old data directory to `cubit`. If Cubit has already created a directory, back
   it up separately first; do not merge two installations' state. Keep `persistence`, `attachments`,
   `workspaces`, `settings.json`, and `workspace-windows.json` together. Preserve document versions
   and IDs. The schema version does not change for this rename.
2. In each Project repository, run `git worktree list --porcelain` to identify managed worktrees.
   Because the data directory moved, run `git -C <repository> worktree repair <new-worktree-path>`
   for each copied worktree under `cubit/workspaces/<work-item-id>`. Then verify its status from
   the new location. Keep the old copy as a backup and avoid using both copies after repair.
3. Rename each managed branch from `ai-agile/<work-item-id>` to `cubit/<work-item-id>` using
   `git -C <new-worktree-path> branch -m <old-branch> <new-branch>`. Check that the destination
   branch does not already exist; do not force the rename. If branches were published, coordinate
   remote branch and pull-request changes separately.
4. Edit `persistence/app-state.json` manually. Update each affected Work Item's `workspace.branch`
   to match its renamed Git branch. Review saved paths in Projects, timeline payloads, Conversations,
   and `workspace-windows.json`; replace the old data-directory prefix wherever it refers to the
   copied state. JSON paths on Windows require escaped backslashes. Only change repository paths
   if you also moved the repository itself. Review any backup JSON files you intend to restore too.
5. Provider IDs used for local Codex model routing now start with `cubit_` instead of `ai_agile_`.
   To start a new provider thread for a retained Conversation, set its `provider.threadId` and
   `provider.turnId` to `null`. Its displayed history remains, but is not automatically replayed to
   the new thread. Start a new Conversation with the necessary context if needed. Existing external
   Codex threads may still carry their original provider metadata.
6. Launch Cubit. Check Projects, Work Items, attachment previews, and each worktree's branch and
   diff before starting a Run. Reauthenticate providers if necessary. Stop and restore the backup
   if state is rejected or paths are wrong; do not overwrite your only good copy.

The package and executable name are `cubit`, the displayed name is Cubit, and the application ID
is `com.cubit.app`. Update local launch scripts and shortcuts accordingly. The source checkout
directory and Git remote are not renamed by the application. No automatic compatibility loader
or migration script is included.
