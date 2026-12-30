# Terminal

Open the bottom panel with Ctrl+Backquote or Ctrl+J when a Project is selected. New terminals start in the Project's current checkout, or in the selected Work Item's existing worktree. Opening a terminal never changes branches. The description shows the shell and its starting directory.

The plus button starts another terminal. Its adjacent dropdown starts a terminal using another installed shell. Split creates another pane in the selected group. Terminal navigation appears only when the Project has multiple terminals.

Hiding the panel keeps shells and scrollback alive. Switching Projects restores their respective terminals. Closing the final terminal hides the panel; reopening it starts a new shell. Quitting the application ends all shells.

| Action                          | Shortcut                         |
| ------------------------------- | -------------------------------- |
| Show/hide panel                 | Ctrl+Backquote or Ctrl+J         |
| New terminal (also opens panel) | Ctrl+Shift+Backquote             |
| Split terminal                  | Ctrl+Shift+5                     |
| Previous/next terminal group    | Ctrl+PageUp / Ctrl+PageDown      |
| Previous/next split pane        | Ctrl+Shift+[ / Ctrl+Shift+]      |
| Close active terminal           | Ctrl+Shift+W                     |
| Maximize/restore panel          | Ctrl+Shift+J                     |
| Clear terminal scrollback       | Ctrl+Shift+K                     |
| Copy selection / paste          | Ctrl+Shift+C / Ctrl+Shift+V      |
| Select all                      | Ctrl+Shift+A                     |
| Scroll one page                 | Shift+PageUp / Shift+PageDown    |
| Scroll to top/bottom            | Ctrl+Shift+Home / Ctrl+Shift+End |
| Previous/next command           | Ctrl+Shift+Up / Ctrl+Shift+Down  |
| Open link in system browser     | Ctrl+click (Cmd+click on macOS)  |

Terminal-specific shortcuts apply while focus is in the panel. New terminal and maximize also work from the editor while a Project is selected. On macOS, Command also works in place of Ctrl for these panel actions. Normal shell editing, completion, history and interrupt shortcuts pass through to the shell.

Command jumping uses OSC 133 prompt markers. PowerShell receives prompt integration that preserves its existing prompt and profile. Other shells support command jumping when their own configuration emits OSC 133; ordinary scrollback navigation works in every shell.

Drag the panel's top edge to resize it, snap it to the top to maximize, or drag down to collapse. The resize handle also supports the Up and Down arrow keys. The maximize button restores the previous height.
