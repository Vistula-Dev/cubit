# UI refactor: general layout

We will start switching the UI into a new (hopefully final) concept. It will be a radical change: the application will now revolve around a single layout with changing panels. We will start by establishing the general layout without populating it yet. Don't worry if some (possibly all) information becomes transiently unavailable, we will bring it back in due course.

## General concept

The layout should support a workbench-style interface where the user can simultaneously work with:

- left-side navigation / context list,
- a main content view,
- a right-side supporting panel,
- a bottom terminal panel.
  The goal is to make it feel like a mix of project workspace + chat + kanban + coding tool, without changing the structure shown in the sketch.

## Additional details

- Follow the attached sketch closely. Do not invent the layout.
- The main panel will need a navigation area on top, so reserve enough space for it.
- The main panel must always be the visual focus.
- All navigation actions in this layout will be confined: they will switch out a single panel rather than the entire application.
- Keep existing views and components intact until asked to remove them.
- The overall theme (colors, fonts, etc.) remains unchanged for now.

## Task

Create the skeleton of the new layout. Ignore any temporary loss of functionality. The content of the panels is highly secondary for now, you can put anything there just to get a feel of the space. Stay subtle with this, don't clutter it too much with placeholders.
