---
name: file-ticket
description: Use when asked to file, add, create, make, post, open or otherwise record a ticket or issue.
---

# File Ticket

Turn a request into at most one new GitHub issue that covers only what the tracker and the application do not cover yet. Command conventions are in [Issue tracker](../../../docs/agents/issue-tracker.md).

If the request is too vague to tell what outcome the user wants, ask before going on.

## 1. Check for existing tickets

Search open **and** closed issues with several queries: the user's words, the terms from [CONTEXT.md](../../../CONTEXT.md), and the names of the affected screen or component.

```sh
gh issue list --state all --search "<terms>" --json number,title,state,stateReason,url
```

Read the body and comments of every plausible match (`gh issue view <number> --comments`); a title is not enough to judge. Then classify the request:

- **Identical:** an issue asks for the same outcome. Name it (number, title, state, link) and stop. Create nothing and edit nothing.
- **Similar:** an issue covers part of the request. Name it, narrow the request to what it leaves uncovered, and carry only that remainder forward.
- **New:** nothing covers it. Carry the whole request forward.

A closed issue counts as coverage, with one exception: if it was closed as completed and the user reports the problem as still happening, treat it as a possible regression and let step 2 settle it.

## 2. Investigate the current state

Look at the latest commit on `dev`, which may differ from the checked out branch and the working tree. Fetch it, then read it in place so that the user's checkout stays untouched:

```sh
git fetch origin dev
git grep <pattern> origin/dev -- src
git show origin/dev:<path>
```

Keep it brief: find out how the application behaves today in the area of the request, enough to state it with confidence. Designing the fix belongs to whoever picks up the ticket.

If part of the request already works, drop that part. If all of it works, tell the user where, and stop. If you could not confirm a reported bug from the code, say in the ticket that it is the user's report.

## 3. Create the issue

Name the concrete behavior, using the terms from `CONTEXT.md`. Title the issue after the expected outcome. Use this body:

```markdown
## Current behavior

What the application does today.

## Expected outcome

What it should do instead, as behavior the user can observe.

## Done when

- [ ] One independently checkable condition per line.

## Related issues

- #<number>: what it covers, which this issue therefore leaves out.
```

Omit "Related issues" when there are none. Describe behavior rather than line numbers or an implementation plan, so the ticket stays true as the code changes.

Label it from `gh label list`, using only labels that exist. Add `ready-for-agent` only when no product or design decision is left open (see [Triage labels](../../../docs/agents/triage-labels.md)).

Publish without asking for another confirmation, since the user already asked for the ticket. Then report the issue's link, its labels, and anything you left out because it was already covered.

## Helpful external skills

Use these when they are installed; the steps above stand on their own without them. Where their templates or workflows disagree with this file, this file wins. Some of Matt Pocock's skills can only be started by the user, so read their files as guidance instead of invoking them.

- `mattpocock-skills:triage`: its `AGENT-BRIEF.md` explains how to write a ticket an agent can work from.
- `mattpocock-skills:to-tickets`: how to slice work too large for one issue. Propose the split to the user before creating more than one.
- `mattpocock-skills:to-spec`: for turning a long design discussion into a spec.
- `mattpocock-skills:grilling`: for when the expected outcome is still undecided and the user wants to work it out.
