# Installed skill contracts

The Project editor's prescribed skill flow previews Matt v1. Choosing an installed
skill enables the Project configuration. Slots keep the application's fixed
Planning → Implementation → Review sequence and human gates. Preset changes affect
future attempts; active attempts retain their captured methods.

The curated mapping and approved Cubit adaptations are recorded in
[the review package](prescribed-skill-workflow-review.md). `grill-me` needs
`grilling`; `implement` needs `tdd` and `code-review`. The current integration cannot
prove delegation availability, so methods requiring delegation are shown as
unsupported. It does not claim a native dispatch proves activation.

Installed replacements declare their contracts with a `cubit-skill.json` next to
`SKILL.md`, supplied by the package author. Cubit reads declarations and never
installs or rewrites global skills. Ordinary direct mentions do not require a
slot declaration, but still pass package capture and declared requirement checks.

```json
{
  "slots": ["planning", "specification"],
  "runtime": "codex",
  "helpers": [],
  "tools": [],
  "support": ["references/output-contract.md"]
}
```

Slots are `discovery`, `specification`, `tickets`, `planning`, `implementation`, and
`review`. Contracts promise the corresponding output and authority described in
the UI. Arbitrary Markdown is not inferred to satisfy these contracts. Unknown
runtimes and nonempty tool requirements are rejected because the runtime catalog
does not expose a tool capability inventory. This is conservative compatibility
validation, not a guarantee that an agent will produce valid output; existing main
validation and human gates still own acceptance.

Helpers resolve within the selected source/scope first, including enabled internal
helpers that cannot be directly invoked by a user. Missing or ambiguous helpers
block dispatch. Only selected root inputs are explicitly dispatched; helper
content is captured separately. Direct `$name` mentions work only when unique;
autocomplete preserves the selected identity as `$name@<identity>` so duplicate
names remain distinct. Repository-local selections map by exact package location
relative to the Project into a Work Item Workspace, never by name alone.

Capture includes `SKILL.md`, its declaration, explicitly listed support files, and
local Markdown links recursively. It allows at most 32 files / 256 KiB per package
and 32 skills / 1 MiB per method. Only Markdown, text, JSON, TypeScript, JavaScript,
Python, and shell files are retained. Dot paths, credential/secret/token path
segments, unsupported file types, missing references, package escapes, and symlink
escapes block execution. Unlinked support must be explicitly listed; the package
directory is never recursively copied. Skills requiring unrelated filesystem
content must be revised by their author before they can be captured safely.

Each Turn records captured content, selected input identities, and acknowledged native dispatch.
Implementation Runs pin the method for all continuations. Changed or missing
content blocks the next dispatch and requires explicit review/new-attempt action;
restoring the identical captured content permits continuation. Work Item
Conversations offer **Restart with current Project method** to pin the reviewed
current configuration into a new attempt. Implementation restart preserves prior
Run history and workspace changes, opens a fresh runtime thread, and does not
commit or publish. Compatibility is also checked before accepting a plan, so a
missing Implementation method does not consume its acceptance proposal. Preflight checks
run again immediately before native dispatch. The runtime still reads native
package paths; file changes during an already running runtime Turn cannot be
prevented by this integration.

Automatic specification generation uses a main-owned advisory context and retains
its method in a read-only generation-history Conversation linked by Idea identity.
It does not adopt decisions, save a specification revision, create Work Items, or
publish anything. Ticket generation can use the same main-owned context seam when
the separate local-delivery task supplies that flow.
