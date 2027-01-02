# Functional top menus

Keep the existing title-bar appearance and expose existing Cubit actions through File,
Edit, View, Go, Run, and Terminal menus. Omit Selection and Help until they have useful
implemented contents. Do not add dependencies or new product features.

Menus and shortcuts must call the same feature-owned handlers. Disable unavailable
actions, preserve confirmation and unsaved-change guards, and target the active view.
Support keyboard navigation, hover switching, and access in narrow windows. Editing
commands must retain the focused editor and selection when a menu opens.

File exposes creation, tab closing/reopening, and settings. View exposes panels and
existing editor layouts. Go exposes content search, Ideas, Inbox, Daily briefing, the current
Project, and adjacent tabs/groups. Run exposes existing conversation controls. Terminal exposes
session creation, splitting, closing, clearing, switching, shell selection, and panel sizing.

Follow-ups outside this task: command palette, shortcut reference, Help/About,
update checking, and application navigation history.
