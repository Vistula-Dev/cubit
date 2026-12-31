# Cubit

In this project we are developing an application to unify task management with agentic coding workflows.

## Project stack

This list may be updated as the project develops, but the foundations will stay fixed.

- This project uses Electron with React and TypeScript.
- Packages are managed with pnpm and compilation is done with Vite.
- The project uses Mantine components and Tailwind styles.

## Repository guides

- **Development and architecture.** Read [Development](docs/development.md) for setup, Electron process boundaries, test placement, and CI.
- **Domain changes.** Before changing Projects, Ideas, Work Items, agent execution, or provider integration, read [CONTEXT.md](CONTEXT.md) for current language and invariants. The [agentic execution design](docs/agentic-execution-design.md) records the historical decisions.
- **Providers and settings.** Read [Provider Settings](docs/provider-settings.md) for provider discovery, runtime behavior, and difficulty estimates. Read [Local application settings](docs/settings.md) for settings storage and editing.
- **Workbench.** Read [Workbench tabs](docs/workbench-tabs.md) when changing tabs, splits, floating windows, or their shortcuts.
- **Releases.** Read [Releasing Cubit](docs/releasing.md) for platform packages, signing credentials, and the release workflow.

## Dependencies

- You **MAY ONLY** add new packages with the user's permission, or if directly prompted. If you believe a new package is necessary, ask for permission first.

## General coding standards

- You **MUST** use best practices for TypeScript and every framework and package used.
- Every logical entity that needs data **MUST** be defined as a class, interface, or type, as appropriate.
  - Each major class **MUST** be in its own file.
  - Simple types, especially props, **SHOULD** be defined alongside other entities they relate to.
  - In other cases, exercise judgment.
- Every piece of information **MUST ONLY** be stored authoritatively in one place. All derivative information **MUST** be computed by reading from that place.
- After editing files, you **MUST** run Prettier explicitly on every file you changed. Do not rely on editor format-on-save.
- The application is still at a very early stage. If any breaking change is made, you **MUST NOT** create compatibility code unless very clearly asked for it.

## Frontend rules

- Use React function components to organize the interface.
  - Any repeated pattern **MUST** be abstracted into a component.
  - If a non-repeated component grows past 50 lines, separate out a logical inside section.
  - Always define components in a logical order, from innermost to outermost. Define the default component in a file, if any, last.
- Remember to keep React state tightly bound: state updates should only re-draw the elements that might be affected.
  - In particular, text inputs should not re-draw anything except themselves unless there is a clear reason for outside re-draws.
- Prefer Mantine components over custom ones where possible.
- You **MUST** use Tailwind theme colors.
  - You **MUST NOT** hardcode colors.
  - You **MUST NOT** directly apply default Tailwind colors unless specifically prompted.
  - Discuss adding a theme color if the existing theme is insufficient.
- Use Phosphor for icons. Never hardcode SVG tags.
- Use Mantine styling, but always override Mantine colors with theme colors.
- When a button cannot be used at a given moment, prefer disabling it to making it empty.
- Always ensure that the content and background of a button, no matter the Mantine class, are visually distinct. Double-check Mantine styling priority as required.
- Prefer icons to text for control/action buttons (e.g. add, delete, refresh).
  - If the meaning of the button may be unclear for some users, use a tooltip.
  - For highly non-standard buttons, you may use text.
  - Form submit buttons must always use text.
- When adding new elements to an existing view, try to harmonize with the existing elements.
  - For example, when adding a new control, find the controls and add it with a matching style.
  - Respect any prior section structure and add new sections where most suitable.

## Workplace rules

- Ask questions liberally. Make sure to ask whenever the prompt is ambiguous, or when creative decisions need to be made.
- When asked to fix an issue, with or without prior diagnosis, only apply the changes needed to address that issue, without touching unrelated or superfluous functionality.
- Only run tests whose outcome may plausibly have changed.
- When a pull request changes anything the user can see, its description **MUST** have both of these sections. See [Pull requests with visible changes](docs/development.md#pull-requests-with-visible-changes).
  - **Screenshots** shows the same view before and after the change. Capture the before image first, while the base branch is still built. For something new, before is the same place without it.
  - **How to test** gives numbered steps for trying the change by hand, without reading code: how to start the app, what to open and click, and what should appear.
- When a pull request changes `src`, decide whether a reviewer can easily reach the result by hand. CI fails without one of these in the description. See [Demos](docs/development.md#demos).
  - **Hard to reach**, such as an error, a limit or an interrupted operation: you **MUST** write a demo for it, run it, and put `pnpm demo <name>` in How to test. Delete the demos left by earlier pull requests in the same change.
  - **Easy to reach, or no visible effect:** write `No demo: <reason>`.

## Agent skills

### Issue tracker

Issues are tracked in this repository's GitHub Issues. See `docs/agents/issue-tracker.md`.

### Triage labels

The default five-role triage vocabulary is used. See `docs/agents/triage-labels.md`.

### Domain docs

This repository uses a single-context domain layout. See `docs/agents/domain.md`.

### UI changes

Before adding new UI elements or substantially changing existing ones, read and follow [your-ui-is-ass](.agents/skills/your-ui-is-ass/SKILL.md).

### Pull request repair

When asked to fix or handle a pull request, read and follow [unfuck-pr](.agents/skills/unfuck-pr/SKILL.md).

### Filing tickets

When asked to file, create or post a ticket or issue, read and follow [file-ticket](.agents/skills/file-ticket/SKILL.md).
