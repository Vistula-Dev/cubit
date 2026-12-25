# Existing Electron scenarios

[Flow map](../README.md)

These links point to named test definitions at d4e0eda. They describe intended behavior. They were not executed as part of this documentation review. A parameterized definition can cover multiple cases.

## conversations

- [Codex search citations resolve, persist, and recover from retained thread history](../../../e2e/conversations.spec.ts#L36)
- [built app restores the Project Conversation without renderer execution authority](../../../e2e/conversations.spec.ts#L164)
- [Conversation displays streamed text before completion and formats the final response](../../../e2e/conversations.spec.ts#L180)
- [code blocks copy their exact code while a response streams](../../../e2e/conversations.spec.ts#L227)
- [Conversation sends with the keyboard](../../../e2e/conversations.spec.ts#L277)
- [Project preset inspection and replacement persist and dispatch the selected installed method](../../../e2e/conversations.spec.ts#L365)
- [Matt and Superpowers presets can be selected and survive reload](../../../e2e/conversations.spec.ts#L417)
- [preset diagnostics stay collapsed, filter by status, and reveal individual package details](../../../e2e/conversations.spec.ts#L443)
- [chat skill autocomplete inserts a chip and invokes the skill natively](../../../e2e/conversations.spec.ts#L483)
- [composer handles repeated letter and deletion keydowns without losing text](../../../e2e/conversations.spec.ts#L527)
- [message lists hide the placeholder and Shift+Enter continues or exits the list](../../../e2e/conversations.spec.ts#L558)
- [chat composer stays at the panel bottom while messages scroll and the terminal opens](../../../e2e/conversations.spec.ts#L596)
- [a long conversation keeps its reading position across a restart](../../../e2e/conversations.spec.ts#L658)
- [pasted Markdown is in the composer before the next key press](../../../e2e/conversations.spec.ts#L741)
- [file drag overlays only the composer input without shifting controls or reaching the editor](../../../e2e/conversations.spec.ts#L764)
- [model changes retain attachments and enforce capabilities in the UI and backend](../../../e2e/conversations.spec.ts#L831)
- [providers without image or filesystem capabilities disable attachments and reject file drops](../../../e2e/conversations.spec.ts#L878)
- [app attachment limits apply without provider limits and accepted files survive restart](../../../e2e/conversations.spec.ts#L928)
- [slash skills stay visible while typing a hyphenated name](../../../e2e/conversations.spec.ts#L1031)
- [model provider collapse preferences survive an application restart](../../../e2e/conversations.spec.ts#L1051)
- [Conversation renders safe GFM, activity, and a visible attachment preview](../../../e2e/conversations.spec.ts#L1085)
- [planning proposals, estimate details and saved versions share the conversation sidebar](../../../e2e/conversations.spec.ts#L1431)
- [an accepted plan is implemented, reviewed with its checks and corrected in the same Conversations](../../../e2e/conversations.spec.ts#L1521)
- [method restart appears when planning is blocked by a changed skill](../../../e2e/conversations.spec.ts#L1668)
- [switching to an unowned branch and deleting a Conversation ask first](../../../e2e/conversations.spec.ts#L1720)
- [a failed Turn shows its error on the Turn and a failed send shows it below the composer](../../../e2e/conversations.spec.ts#L1785)
- [a failed stage action shows its error below the composer](../../../e2e/conversations.spec.ts#L1825)
- [a stage button that starts a Turn clears the error below the composer](../../../e2e/conversations.spec.ts#L1851)
- [an unavailable provider shows one error until a Turn starts](../../../e2e/conversations.spec.ts#L1868)
- [a sent message leaves the composer at once and shows that the agent is starting](../../../e2e/conversations.spec.ts#L1899)
- [a message that could not be sent returns to the composer before newer text](../../../e2e/conversations.spec.ts#L1934)
- [an Idea discussion shows that the agent is starting](../../../e2e/conversations.spec.ts#L1983)

## diagnostics

- [diagnostic reports capture renderer errors, export redacted JSON, and offer next-launch review](../../../e2e/diagnostics.spec.ts#L22)
- [diagnostic reports survive renderer crashes and unexpected application exit](../../../e2e/diagnostics.spec.ts#L112)

## github

- [GitHub summary shows empty branch and PR states and keeps details available](../../../e2e/github.spec.ts#L18)
- [GitHub integration reuses the CLI account, pushes the branch, and creates a draft PR](../../../e2e/github.spec.ts#L78)
- [GitHub PR target discovery retries and renders a sole target as text (unpushed=${needsPush}, review override=${skipReview})](../../../e2e/github.spec.ts#L260)
- [GitHub PR picker searches repository PRs, explains unrelated branches and retries linking](../../../e2e/github.spec.ts#L434)
- [an open pull request explains why it cannot merge, toggles auto-merge and merges](../../../e2e/github.spec.ts#L551)
- [GitHub setup recovers discovery and save failures, resets branches per repository, and cancels safely](../../../e2e/github.spec.ts#L637)
- [GitHub setup shows sign-in before loading repository branches](../../../e2e/github.spec.ts#L810)
- [GitHub branch status follows the remote branch in the main window and sidebar](../../../e2e/github.spec.ts#L895)
- [a merge on GitHub completes the Work Item with only the board open](../../../e2e/github.spec.ts#L959)
- [GitHub shows a running and a failed automatic branch publication in both views](../../../e2e/github.spec.ts#L1029)
- [GitHub hidden task views stop background requests and visible views poll at most twice a minute](../../../e2e/github.spec.ts#L1064)
- [GitHub automatic branch publication preference is enabled by default and can be disabled](../../../e2e/github.spec.ts#L1126)
- [GitHub pull request target preference defaults to Project and persists source selection](../../../e2e/github.spec.ts#L1153)
- [GitHub settings explain missing and signed-out CLI setup without application configuration](../../../e2e/github.spec.ts#L1182)

## ideas

- [Idea overview organizes tracked and suggested questions and remembers discarded suggestions](../../../e2e/ideas.spec.ts#L19)
- [reviewed Idea delivery generates editable slices, creates one local batch, retains sources and adopts changes after restart](../../../e2e/ideas.spec.ts#L84)
- [Idea results follow the planning pattern with a readable proposal and explicit editing and review](../../../e2e/ideas.spec.ts#L282)
- [Ideas creator separates active entries and opens archived entries in a modal](../../../e2e/ideas.spec.ts#L399)
- [Idea discussion controls select uniquely named chats and save a finding from message actions](../../../e2e/ideas.spec.ts#L455)
- [Ideas navigation keeps the boundary that the user set](../../../e2e/ideas.spec.ts#L538)
- [navigation lists Ideas in Personal and project groups or by recent activity](../../../e2e/ideas.spec.ts#L571)
- [Project scaffolding from an Idea retains dismissed edits and creates only on submission](../../../e2e/ideas.spec.ts#L679)
- [Idea discussion supplies findings, questions, answers, summaries and research without retyping](../../../e2e/ideas.spec.ts#L757)
- [specification saves require changes and reverting edits restores the unchanged state](../../../e2e/ideas.spec.ts#L824)
- [an unedited Idea proposal follows new choices in the discussion](../../../e2e/ideas.spec.ts#L883)
- [Idea specification drafts directly from discussion without manually saving findings](../../../e2e/ideas.spec.ts#L941)
- [Idea discovery retains personal history, focused decisions and exact reviewed revisions after restart](../../../e2e/ideas.spec.ts#L1012)
- [Idea specification protects structural edits, evidence edits, stale drafts and floating transfer](../../../e2e/ideas.spec.ts#L1205)
- [Idea Project removal is rejected before child runs are discarded](../../../e2e/ideas.spec.ts#L1364)

## menus

- [Cubit branding is visible and the explicit data directory is preserved](../../../e2e/menus.spec.ts#L15)
- [spellchecking covers natural text, excludes constrained inputs and applies themed corrections](../../../e2e/menus.spec.ts#L25)
- [top menus expose existing actions, keyboard navigation and hidden-sidebar controls](../../../e2e/menus.spec.ts#L208)
- [top menus remain accessible in narrow windows](../../../e2e/menus.spec.ts#L274)
- [top menus preserve focused text selection and rich editor history](../../../e2e/menus.spec.ts#L295)
- [top menus run controls follow the focused pane and terminal actions use existing sessions](../../../e2e/menus.spec.ts#L324)
- [workbench panels toggle with VS Code shortcuts and resize by dragging](../../../e2e/menus.spec.ts#L357)
- [left sidebar keeps its controls visible at its minimum width](../../../e2e/menus.spec.ts#L435)
- [search shortcut and sidebar control focus the search input](../../../e2e/menus.spec.ts#L465)
- [search fuzzy toggle resets to the saved preference on every opening](../../../e2e/menus.spec.ts#L500)

## performance

- [runtime performance telemetry and core user interactions stay within budgets](../../../e2e/performance.spec.ts#L62)

## projects

- [project creator initializes an opt-in repository using the saved parent location and editable kebab name](../../../e2e/projects.spec.ts#L8)
- [Project creation keeps an actionable repository failure open for correction](../../../e2e/projects.spec.ts#L68)
- [project editor saves GitHub settings on blur, resets the target and disconnects beside the repository](../../../e2e/projects.spec.ts#L88)
- [project editor opens a tab, autosaves fields and checks, and protects invalid drafts](../../../e2e/projects.spec.ts#L206)

## settings

- [app windows are granted only the web permissions the interface uses](../../../e2e/settings.spec.ts#L10)
- [settings mounts selected controls and caps font results after filtering](../../../e2e/settings.spec.ts#L22)
- [font selectors group built-ins before system fonts and apply independent preferences](../../../e2e/settings.spec.ts#L51)
- [font selectors retain built-in choices and manual entry when discovery fails](../../../e2e/settings.spec.ts#L133)
- [settings UI and JSON share a local file, recover from invalid external edits, and persist after restart](../../../e2e/settings.spec.ts#L159)
- [preferences share a save button and confirm unsaved changes on close](../../../e2e/settings.spec.ts#L224)
- [provider settings show remaining quota, keep drafts between providers, and expose readable controls](../../../e2e/settings.spec.ts#L272)
- [unsaved provider edits survive a search that leaves every category reachable](../../../e2e/settings.spec.ts#L313)
- [recommended models are offered once for connected providers and fill only empty steps](../../../e2e/settings.spec.ts#L332)
- [every provider card opens its connection settings without logging an app error](../../../e2e/settings.spec.ts#L370)

## supportingPanel

- [only visible Changes panels poll and provider state stays event driven](../../../e2e/supportingPanel.spec.ts#L13)
- [right sidebar tabs can be reordered without changing the active panel](../../../e2e/supportingPanel.spec.ts#L49)
- [adding an open supporting tab selects it without creating duplicates](../../../e2e/supportingPanel.spec.ts#L89)
- [workspace folders expand inline and start collapsed](../../../e2e/supportingPanel.spec.ts#L116)
- [middle click closes active and inactive right sidebar tabs](../../../e2e/supportingPanel.spec.ts#L142)
- [closing right sidebar tabs keeps the workspace mounted](../../../e2e/supportingPanel.spec.ts#L164)
- [right sidebar switches from task conversation changes to Kanban overview](../../../e2e/supportingPanel.spec.ts#L213)
- [supporting tabs retain context and provide scrollbar-free overflow navigation](../../../e2e/supportingPanel.spec.ts#L369)
- [the window refuses other pages and embedded content outside the sandboxed browser](../../../e2e/supportingPanel.spec.ts#L409)

## taskSources

- [ClickUp journey connects, previews publication and import, and retains offline conflicts and scope proposals](../../../e2e/taskSources.spec.ts#L19)
- [ClickUp editors share local fields and upload only reviewed changes](../../../e2e/taskSources.spec.ts#L246)
- [ClickUp drafts survive a failed upload on closing and follow a mapped stage](../../../e2e/taskSources.spec.ts#L355)
- [ClickUp project settings add and remove lists in a table and save independent mappings with a shared comment toggle](../../../e2e/taskSources.spec.ts#L425)
- [GitHub Issues journey connects upstream, browses and imports reviewed work, and edits native metadata](../../../e2e/taskSources.spec.ts#L589)

## terminal

- [Edit Select All selects terminal output rather than the helper textarea](../../../e2e/terminal.spec.ts#L9)
- [terminal menu editing restores shell input focus after closing](../../../e2e/terminal.spec.ts#L26)
- [terminal sessions support raw input, shell selection, splits, keyboard navigation and panel lifetime](../../../e2e/terminal.spec.ts#L38)
- [terminal links open in the system browser only with the modifier key](../../../e2e/terminal.spec.ts#L163)
- [terminal close shortcut targets the focused pane before focus state commits](../../../e2e/terminal.spec.ts#L256)
- [terminal close shortcut sees a new pane during its initial focus effect](../../../e2e/terminal.spec.ts#L295)
- [Project terminals survive navigation and start other installed shell profiles](../../../e2e/terminal.spec.ts#L330)
- [clearing ${shellName} keeps the next command near the top for keyboard and menu actions](../../../e2e/terminal.spec.ts#L432)

## workItems

- [built Electron app keeps the renderer sandboxed and opens the Work Item timeline](../../../e2e/workItems.spec.ts#L11)
- [work item edits autosave, reserve controls, stack in narrow panes and confirm deletion in a modal](../../../e2e/workItems.spec.ts#L51)
- [work item timeline filters levels and keeps details collapsed](../../../e2e/workItems.spec.ts#L169)
- [work item creator selects project and status, and assistance resets status to Draft](../../../e2e/workItems.spec.ts#L221)
- [project Kanban counts and collapses columns without widening their neighbors](../../../e2e/workItems.spec.ts#L281)

## workspace

- [${side} panel snaps at half its minimum and reopens during the same drag](../../../e2e/workspace.spec.ts#L28)
- [a Project creates a Conversation and reopens its tab from the sidebar](../../../e2e/workspace.spec.ts#L84)
- [workspace tabs replace previews, deduplicate entities and support keyboard and middle-click closing](../../../e2e/workspace.spec.ts#L182)
- [work item tabs protect invalid unsaved edits with save, discard and cancel](../../../e2e/workspace.spec.ts#L233)
- [sidebar drops open tabs in an empty workspace and tab dragging reorders them](../../../e2e/workspace.spec.ts#L261)
- [dragging creates equal nested splits, retains mounted drafts, resizes and restores groups](../../../e2e/workspace.spec.ts#L317)
- [arrange controls reorder, split and move tabs using the keyboard](../../../e2e/workspace.spec.ts#L375)
- [tab context controls pin tabs, preserve them on bulk close, reopen, and protect dirty views](../../../e2e/workspace.spec.ts#L394)
- [Idea sidebar follows the focused inner editor and survives joining](../../../e2e/workspace.spec.ts#L426)
- [split commands copy sole tabs, layouts preserve mounted drafts, and inner splits guard joining](../../../e2e/workspace.spec.ts#L491)
- [multi-selection drags tabs together, group handles move whole groups, and hovering activates a tab](../../../e2e/workspace.spec.ts#L528)
- [floating windows move drafts, share project changes, restore sessions and protect closing](../../../e2e/workspace.spec.ts#L563)
- [floating transfers wait for attachments before moving the conversation draft](../../../e2e/workspace.spec.ts#L627)
- [workspace keyboard controls reorder, split, focus groups, maximize, pin and reopen views](../../../e2e/workspace.spec.ts#L670)
- [workspace restores tab order, selection, work item drafts, scroll and panel preferences](../../../e2e/workspace.spec.ts#L728)
- [workspace restores scroll after work item content becomes tall enough](../../../e2e/workspace.spec.ts#L787)
- [conversation drafts and attachments survive restart and offer discard without sending on Save](../../../e2e/workspace.spec.ts#L880)
- [restoration removes tabs for deleted entities and preserves the remaining selection](../../../e2e/workspace.spec.ts#L945)
- [main-view navigation promotes the source preview before opening or focusing its destination](../../../e2e/workspace.spec.ts#L969)
- [locked groups route navigation elsewhere and layout presets retain empty destinations](../../../e2e/workspace.spec.ts#L1008)
