# Adding repo initialization in the project creator

We will be adding the option to initialize a repo while creating a project.

## Behavior

- The project creator should have the option to create a new Git repository while creating a new project.
- This option should create a new directory/folder on the user machine and initialize Git inside it.
- The creator should allow the user to specify the name and location of the repo.
  - The location should have a default value.
  - The name should default to being a kebab-cased version of the project name (e.g. "Python calculator" becomes "python-calculator")
- There should be a preference for the default repo location, in turn defaulting to something reasonable on each platform.
- The repo creation workflow should work on both Windows and *nix systems.

Out of scope: GitHub/remote creation.

## Interface

The location selector and name input should be at the end of the project creation form.

## Final remarks

Before implementing:

- Confirm you have read everything.
- Ask any questions required to resolve ambiguities.
- Once satisfied, divide the task into verifiable steps and explain them.
- Wait for confirmation that you can start implementing.

Good luck.
