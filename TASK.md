# Project scaffolding from Ideas

We will be adding the option to scaffold a project from a developed Idea.

## Behavior

- It should be possible to create a new project from an Idea.
- There is no strict requirement on the maturity of the Idea, but it should at least have some user interaction beyond creation.
- This mechanic should use the pre-existing project creation workflow, with the form pre-filled with reasonable defaults.
- The project creator should not auto-submit, but rather wait for ordinary user submission; dismissing the modal creates nothing but keeps the values in case of a new attempt

### Default values

Project name:

- It need not be identical to that of the Idea
- It should be short and descriptive
- It should be a noun phrase rather than an imperative
  - For example, "C++ Stock Tracker" is better than "Build a stock tracker with C++"
- If the user has made a decision about the name of the project, that should be used instead

Color: chosen at random from the theme palette

Project description:

- It should be terse and optimized for human reading, ideally a single paragraph
- It should focus on the core characteristics of the project, including but not limited to:
  - Product type (e.g. web application, embedded script)
  - Main programming language
  - Key frameworks (e.g. Next.js, Unity)
    - Secondary frameworks (like Tailwind in Next.js apps) may be skipped
  - Other characteristics (e.g. target platform) where relevant to the concept
- It need not, and should not, exactly replicate the description of the Idea

Create Git repository: on by default (contrary to the normal flow)

Repository location: keep default

## Interface

- Add a "Create project from Idea" button on the bottom of the "Project" section of the "Idea" right sidebar; it should only be visible if no project is attached
- Use the existing project creation modal for the rest of the process

## Final remarks

Before implementing:

- Confirm you have read everything.
- Ask any questions required to resolve ambiguities. Use the `grill-with-docs` skill if available.
- Once satisfied, divide the task into verifiable steps and explain them.
- Wait for confirmation that you can start implementing.

Good luck.
