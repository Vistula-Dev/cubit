---
name: unfuck-pr
description: Use when asked to unfuck, fix, handle, rescue, finish, or unblock a pull request, including addressing its review comments, repairing failing CI, or resolving its merge conflicts. Not for reviewing a pull request without changing it.
---

# Unfuck PR

Get a pull request ready to merge: no conflicts, passing checks, every review comment answered, and a description that matches the code. If the user names only one of these problems, fix only that one and mention any others you noticed.

## 1. Find the PR

Use the number or URL the user gave, otherwise the PR of the current branch (`gh pr view`). If neither identifies one, ask. If the `link_pull_request` tool is available, link the PR to the thread.

Check it out with `gh pr checkout <number>`. If the working tree has uncommitted changes, use a separate worktree so they stay untouched.

## 2. Collect everything that is wrong

Gather all of it before editing, because one fix often settles several complaints, and a conflict resolution can change what a comment refers to.

- **State and conflicts:** `gh pr view <number> --json title,body,baseRefName,headRefName,isDraft,mergeable,reviewDecision,reviews,comments,closingIssuesReferences`
- **Checks:** `gh pr checks <number>`, then `gh run view <run-id> --log-failed` for each failure.
- **Review threads:** `gh pr view` omits inline comments, so query them:

```sh
gh api graphql -F owner='{owner}' -F repo='{repo}' -F number=<number> -f query='
query($owner: String!, $repo: String!, $number: Int!) {
  repository(owner: $owner, name: $repo) {
    pullRequest(number: $number) {
      reviewThreads(first: 100) {
        nodes { id isResolved isOutdated path line comments(first: 30) { nodes { databaseId author { login } body } } }
      }
    }
  }
}'
```

Read the description and any linked issue too, so that fixes keep the PR's intent.

## 3. Fix

- **Conflicts:** merge the base branch into the PR branch. Do not rebase, since that needs a force push and detaches existing review comments. If both sides changed the same behavior and the right result is not obvious, ask.
- **Failing checks:** fix the cause. Do not skip, delete, or loosen a test or check to make it pass. If a failure also happens on the base branch or looks flaky, say so instead of changing unrelated code. Assume each failure originates from the changes, and only blame the base if you find evidence of the same failure in the base itself or in another PR against it.
- **Review comments:** check each claim against the code first. Bot reviewers are often wrong, and an outdated thread may already be fixed. Then fix it, or explain why not. Ask the user about comments that need a product or design decision, or that widen the PR's scope.

The rules in [AGENTS.md](../../../AGENTS.md) still apply, including formatting, tests, screenshots, How to test, and demos.

## 4. Publish

1. Run the tests whose outcome may have changed.
2. Commit and push to the PR branch. Never force push.
3. Update the description if it no longer matches the change.
4. Reply in each thread you handled, saying what changed (with the commit) or why nothing did:
   `gh api repos/{owner}/{repo}/pulls/<number>/comments/<databaseId of the first comment>/replies -f body='...'`
5. Resolve the threads you fixed that a bot opened. Leave people's threads for them to resolve.
6. Wait for the checks (`gh pr checks <number> --watch`) and go back to step 3 if they fail.

Do not merge, close, approve, or mark the PR ready unless asked.

## 5. Report

State whether the PR is ready to merge. List what you fixed, what you declined and why, and what still waits on the user or a reviewer.
