# 2: Build skill presets and runtime integration

Revision: 2. Status: approved by the user for ClickUp publication on 24 October 2026.
Source: [Create Task Maker](https://app.clickup.com/t/869fm11km).
Specifications: [B](../02-skills-and-local-delivery.md).

## What to build

A user can inspect the prescribed flow, replace compatible installed skills, and run the selected method reliably through existing Project/Work Item Conversations.

Combine the visual prescribed flow, selectable skill slots, compatibility checks, stable source-aware resolution, bounded method capture, and native dispatch across manual and automatic entry points.

## Acceptance criteria

- [ ] Provide one visible Matt-based preset showing each step's purpose, inputs, chosen skill, expected output, and human gate; preserve the fixed governed Stage sequence.
- [ ] Allow compatible installed replacements and direct mentions; report missing tools/helpers or unsupported runtime requirements before execution. Do not install or rewrite global skills.
- [ ] Distinguish duplicate names by source/scope and resolved identity; record selected versus explicitly dispatched versus runtime-reported activity accurately.
- [ ] Capture bounded instruction/support content and identity without following package escapes or copying unrelated secrets; pin methods per attempt and surface changes instead of silently switching instructions.
- [ ] Dispatch native skill inputs in existing Project and Work Item Conversations, including automatic Planning/Implementation starts, using main-derived execution contexts.
- [ ] Declare adaptations for read-only discovery, proposed docs/specs before publication, application-controlled commits, and human acceptance/publication gates.
- [ ] Keep preset configuration distinct from progress; edits affect future attempts, not existing Runs.
- [ ] Build against existing Project/Work Item APIs first. Accept an explicit main-owned advisory context from task 1 when task 3 joins the flow; do not wait for new Idea UI to demonstrate selection and native dispatch.

## Blocked by

None. Can start independently using current Project/Conversation/Work Item behavior.

## Human decision within this task

The source feature requests MK review of skill dependence. Review the chosen preset mapping and Cubit adaptations within this task before implementing that integration; no separate administrative ticket or completed sign-off is implied.

## AI implementation and continuation guide

Inspect the existing skills/list and skills/changed handling in ConversationService, native skill input in CodexConversation, Conversation skill types/autocomplete, planning prompt construction, and automatic Planning/Implementation start paths. Project and Work Item Conversations already exist and are the first integration targets.

Work through these checkpoints inside this single task; do not create more tracker subtasks:

1. Document the initial Matt preset, slot contracts, and visible Cubit adaptations; obtain the source's MK review before integration implementation.
2. Add source-aware skill resolution and compatibility checks using the runtime's actual catalog; exercise duplicate-name and missing-helper cases.
3. Capture bounded method content/identity and pin attempts; reject unsafe package boundaries and changed/missing content explicitly.
4. Add inspectable prescribed-flow configuration and compatible installed slot replacement using current Project context.
5. Carry native inputs through both manual and automatic starts and verify that preset changes cannot mutate active methods or bypass application gates.

At each checkpoint, add or update an externally observable behavioral test and run the relevant focused checks before continuing. Finish with repository-required formatting, lint/type validation, affected tests, and the complete user journey; report the exact checks and any unresolved failures. Do not mark this task complete on scaffolding, schemas, or a successful agent Turn alone: every acceptance criterion and its integrated UI/API behavior must work.

If execution needs another session, retain a concise checkpoint tied to this same task: current objective and accepted decisions, branch/base/HEAD and dirty state, completed criteria, changed entities, exact checks/results, blockers and failed approaches, next concrete action, and completion criteria. The next session must inspect current repository/Git state before trusting the checkpoint. Preserve source/method/input revisions, do not replay already successful external mutations, and do not turn a human-review checkpoint into an invented approval. A checkpoint is continuity evidence, not a new task or an automatic execution permission.

## Validation

Fake-runtime tests for duplicate skill names, changed/missing packages, native inputs, unsafe paths, helper requirements, and all automatic starts; Electron exercise of preset inspection/replacement on an existing Project.

## Ownership and limits

Own preset configuration and skill execution contracts. Integrate first with existing Conversations to remain parallel with task 1. No arbitrary graph editor, full alternative-suite implementation, new runtime framework, or additional Run concurrency.

These are intentionally larger work packages at the user's request. Keep the listed work as internal implementation/checkpoint steps, not another set of tracker subtasks. Read the linked specification for detail, preserve its criteria, and coordinate shared contracts with parallel owners. Run focused behavioral checks and Prettier on changed files. Add no package without permission. When assigned for implementation, complete this task within the repository's execution and approval rules; task creation itself does not start a Run or authorize deployment/publication.
