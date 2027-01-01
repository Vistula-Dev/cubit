# Workbench tabs

## Arrange tabs and groups

Drag a Project, Work Item, Conversation, or Inbox from the sidebar into the editor area to open a permanent tab. A sidebar drop opens a separate view even when that item is already open. Drag a tab along its strip to reorder it, or into another group to move it. Drop near a view edge to create an equal split. Hold Ctrl while dragging a tab to copy its view. Views of the same item share its saved data and keep their own scroll positions. Views of one Work Item also share its unsaved edits, and views of one Conversation its unsent message, as described in [Shared drafts](#shared-drafts). Other views keep their own drafts.

Each group has its own selected tab and preview slot. Resize a divider with the mouse or arrow keys, or double-click it to restore equal sizes. Empty groups collapse automatically. Tab drafts, group selections, and split proportions are restored when the app reopens.

The **Arrange tabs** menu supports keyboard-accessible reordering, splitting, and moving between groups. It also offers group locking and preset layouts (Single, Two Columns, Two Rows, Three Columns, and 2×2 Grid). Ordinary navigation opens elsewhere when a group is locked. Explicit drops can still enter it.

## Manage and split views

Right-click a tab to pin it, close tabs, reopen the last closed tab, split the view, maximize its group, or move or copy it to a floating window. Pinned tabs stay at the front and survive bulk close commands. Ctrl-click to toggle a tab in the selection and Shift-click to select a range. Drag selected tabs together, or use the group handle to drag the whole group. Hover over a tab while dragging to activate it.

Split commands copy the view, including when it is the group's only tab. **Split Editor in Group** shows two independent views inside one tab. Its menu can change their orientation or join them again. Joining asks about unsaved edits in the secondary view first. For a Work Item, both views show the same edits, so **Discard** removes them from both.

## Shared drafts

Every view of a Work Item edits one draft, including views in floating windows. Typing appears in the other views before it is saved, while each view keeps its own cursor, selection and scroll position. All views show **Unsaved changes** until a save stores the edits. A save clears only what it stored, and a failed save keeps everything.

The main process owns the draft in [LiveDrafts](../src/main/drafts/LiveDrafts.ts) and stores it with the other drafts, so it survives a restart. If two windows change the same field at the same time, the later change is refused. Its view shows the newer text and keeps the refused text in a notice until it is used or discarded.

Views of a Conversation share its unsent message: the text with its skill mentions, the chosen branch and the files. Typing in one view keeps the cursor, selection and focus of the others. Closing a view leaves the message in the Conversation, so Cubit does not ask about it. The model is saved with the Conversation itself.

Sending takes the text and the files out of the draft in the main process, so only one view can send them, and every view shows that the message is being sent. If sending fails, the message returns to all views once, before anything typed in the meantime. Edits that did not know the returned text get it added instead of being refused. A window that is sending closes only once the message is sent or has returned. If it reloads or crashes before that, a message that fails does not return, because Cubit cannot tell whether it was sent.

The chosen branch holds until a Turn that began after the choice ends. It stays if that Turn fails.

Each file is one field of the draft, described in [draftAttachments](../src/shared/draftAttachments.ts), and its content stays in the attachment storage that all windows use. The window where a file was added reads and stores it with its [AttachmentQueue](../src/renderer/src/components/conversations/composer/AttachmentQueue.ts), even after the view closed, and a window closes only once its files are stored. If that window reloads or crashes first, or Cubit quits, the file fails and must be attached again.

A new Conversation has no shared draft yet, so its message stays with the view in a [TabMessage](../src/renderer/src/components/conversations/composer/TabMessage.ts). It moves to the [SharedMessage](../src/renderer/src/components/conversations/composer/SharedMessage.ts) once the first message creates the Conversation.

To share a field of another record, add its kind to `liveDraftDocumentSchema`, name its record in `createLiveDrafts` in the [main process](../src/main/index.ts), which also deletes the draft with its record, and read the field with [useSharedDraft](../src/renderer/src/components/workbench/useSharedDraft.ts).

Closing or replacing a view with unsaved edits to one Work Item, Project, Specification, or task breakdown opens a dialog that names the record and its changed fields. **View changes** compares the saved and edited text.

Closing several tabs or a floating window opens one dialog that lists each draft once and asks about it separately. **Keep open** takes its tabs out of the close. **Save all locally** saves complete edits and keeps the rest as drafts. It never uploads, sends or creates anything. An editor describes its draft and the choices it supports with [useTabGuard](../src/renderer/src/components/workbench/tabContext.tsx).

**Keep draft** leaves a Work Item's edits in its shared draft. For anything else, [KeptViews](../src/renderer/src/components/workbench/KeptViews.ts) stores the tab's values in the main process, and the next new tab for the same content opens with them in any window.

## Open an exact place

`useOpenPlace` opens a [place](../src/shared/place.ts), such as a message, a permission request or a setting, in the current window. It resolves with `opened` once the element is in view, or with `missing` after opening the closest existing parent. To let a place open at an exact element, attach the ref from `usePlaceTarget` to it and list the kind in `kindsWithTarget`. Until then, the place opens only its tab.

## Floating windows

Drag a tab or group outside the app to detach it, or use the window commands in its menu. Floating windows save their own tabs and drafts, restore their positions after restarting, and receive live Conversation and Project updates.

Every window also remembers its own panel visibility and sizes, terminal maximization, active group and focus in the `windowState` of its stored session. A new floating window starts with its panels hidden. Open them with the title bar toggles, the View menu or their shortcuts. After a restart, the focus returns to the control that had it, or to the active editor if that control is gone. Shells end with Cubit, so an open terminal panel starts a new terminal with the shell that was selected before.

The new window stays hidden until it has restored the views. The original window then sends any edits typed since, and removes moved views only once the new window shows the latest version. A notice names the views and offers **Cancel**. Meanwhile, those views cannot be closed, moved or split, but you can keep typing in them. If the new window fails, crashes or takes longer than 30 seconds, it is removed, the originals stay open and the notice offers **Retry**. [ViewTransfers](../src/main/windows/ViewTransfers.ts) tracks each transfer.

## Keyboard shortcuts

Ctrl also accepts Cmd where applicable. With a tab active, press Ctrl+Shift+K to start a two-key command, then press the second key within two seconds.

| Shortcut                                | Action                                        |
| --------------------------------------- | --------------------------------------------- |
| Ctrl+P                                  | Open search                                   |
| Ctrl+Shift+Y                            | Open Inbox                                    |
| Ctrl+W or Ctrl+F4                       | Close the current tab                         |
| Ctrl+Shift+T                            | Reopen the last closed tab                    |
| Ctrl+Tab / Ctrl+Shift+Tab               | Next / previous tab                           |
| Ctrl+PageDown / Ctrl+PageUp             | Next / previous tab                           |
| Ctrl+Shift+PageDown / Ctrl+Shift+PageUp | Move tab right / left                         |
| Ctrl+1 through Ctrl+9                   | Focus a numbered editor group                 |
| Ctrl+Alt+Arrow                          | Focus the neighboring group                   |
| `Ctrl+\`                                | Copy the current view into a right split      |
| Ctrl+Shift+K, Ctrl+Arrow                | Move the current tab to the neighboring group |
| Ctrl+Shift+K, M                         | Toggle maximized group                        |
| Ctrl+Shift+K, W                         | Close unpinned tabs in the current group      |
| Ctrl+Shift+K, Enter                     | Toggle pinning                                |
| Ctrl+Shift+K, O                         | Copy the view into a floating window          |
| `Ctrl+Shift+K`, `Ctrl+Shift+\`          | Toggle split inside the current tab           |
| Ctrl+Shift+K, Left / Right              | Focus the first / second in-tab view          |

When changing shortcuts, check the [workbench keyboard handler](../src/renderer/src/components/workbench/useWorkbenchTabKeyboard.ts), the [menu command definitions](../src/renderer/src/components/workbench/workbenchCommandDefinitions.ts), and the [workbench Electron specs](../e2e/workspace.spec.ts).
