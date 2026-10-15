# Improving the search modal

We will be improving the search modal.

## Appearance

- Remove the superfluous "Search" header and the X button.
- Make the placeholder in the text entry muted, keeping user input foreground.
- Each result should consist of an icon indicating its type (project/conversation/work item), followed by its name in foreground color.
- If the match was in the content rather than the name, there should be a contextual snippet below the name line.
  - In that case, the matching string should be highlighted.
  - The context should be roughly 3 words on either side of the hit, and be surrounded by ellipses unless it hits the beginning/end of the relevant content.
- Add a selector to choose whether to search projects only, conversations only, work items only, or all three, defaulting to all three. It should be to the right of the text entry and primarily use icons.

## Behavior

- The current behavior is mostly correct.
- If practical, implement basic fuzzy search (i.e., "hell wld" should find "hello world" since all characters appear in the correct order). Globs, regex, and other advanced search grammars are out of scope.
- Make sure Ctrl+K always opens search, at least when no other modals are open.

## Final remarks

Before implementing:

- Confirm you have read everything.
- Ask any questions required to resolve ambiguities.
- Once satisfied, divide the task into verifiable steps and explain them.
- Wait for confirmation that you can start implementing.

Good luck.
