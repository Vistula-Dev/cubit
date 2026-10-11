# Rebuilding the chat view

We will reconstruct the chat (conversation) view from the ground up into a clean, easy to use form.

## Structure

The conversation view will consist of:

- a header section
- a conversation space
- a message widget

## Header section

The header section will contain:

- the name of the conversation
- the name of the associated work item
- the Kanban stage to which the conversation is related (planning/implementation/review)
  - note that this will eventually not track the work item's state and should be tied to the conversation instead

## Conversation space

The conversation should be displayed in the form of a continuous, text chat-like flow, with clear distinction between user and agent messages. All messages must support Markdown.

### User messages

- Each user message must be displayed in a separate right-aligned rounded-rectangle box with a color distinct from the conversation background. Text in the box must be left-aligned.
- An injected message sent on behalf of the user should be collapsed by default as it is now.
- On hover, time of sending and a copy button should appear below.
- The copy button should copy the message as Markdown.

### System messages

- Each system message must be left-aligned. There should be no background.
- While generating, the message should show what the model is doing (e.g. running a command, using a tool). If there is nothing specific to show, it should default to "Thinking...". This intermediate text should have a subtle animation.
- Messages from the agent during processing should appear temporarily in the output. Command and tool outputs, as well as non-emitted chain of thought, should not.
- During generation, a timer in the format "Working for 1min 23s" should appear above the output.
- Once the agent has finished, the intermediate output should be moved from the main view into a dropdown titled "Worked for Xmin Ys", and the status text ("Thinking..." etc.) should be removed.
- If the conversation allows writing and the agent has edited files in the project repository, a Git diff box should appear right below the message, above the time and copy button.
  - The diff box should be distinct from the background.
  - The diff box should have a header, with "X files changed +Y -Z" on the left and an "Open diff" button on the right.
  - Below the header, there should be a list of files, with the file name on the left and the Git change count (+X -Y) on the right.
  - Clicking the Show Diff button should open a diff viewer in the right panel, making it visible if needed.
  - Clicking a file should do the same and scroll to that file's diff.
  - The diff viewer should use the existing diff display for now.
- On hover, the finished agent message should display time of job finish and a copy button. This does not apply to the intermediate output.

## Message widget

- The message widget will consist of a text area, a message control bar, and a Git control bar.
- The text area and the message control bar will be contained in one rectangular box with a distinct background.
- The Git control bar will be contained in a separate box, narrower than and directly attached to the bottom of the main box.
- The text area will be a rich text editor with the existing controls and keyboard shortcuts. Remember that the content must be sent to the model as Markdown.
  - While implementing this, add automatic Markdown parsing on paste to the editor.
  - Ctrl + Enter should send the message.
- The message control bar should contain:
  - On the left, dropdowns for model target, reasoning effort (if available), and permission level; the settings from these must actually be used for the next response
  - On the right, an attach file button and a send button; there should be room for more buttons to the left as they become necessary
    - The attach file button should allow the user to attach any file that the model can accept, including text and images. The file should be sent to the model along with the next message.
    - The widget should also support pasting an image from the clipboard and dropping a file icon, if feasible.
- The Git control bar should contain:
  - On the left, a worktree selector; note that worktree behavior stays unchanged; this should be disabled in read-only contexts
  - On the right, a branch selector, defaulting to the primary branch of the worktree in read-write contexts and to the current user branch in read-only contexts

## Existing elements

Anything from the existing conversation view not mentioned above is out of scope for now. If any frontend component or entity becomes redundant, remove it completely. However, do not remove any backend data flows.

## Final remarks

Before implementing:

- Confirm you have read everything.
- Ask any questions required to resolve ambiguities.
- Once satisfied, divide the task into verifiable steps and explain them.
- Wait for confirmation that you can start implementing.

Good luck.
