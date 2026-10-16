# Adding the brand

We will add a proper brand to the application.

## Current state

Instead of a proper name, the application uses the placeholder "ai-agile".

## The brand

The name of the application shall be Cubit. The logo is located at resources/favicon.png. The colors remain unchanged.

## Places to change

- Where a human-readable name is needed, replace both "AI Agile" and "ai-agile" with "Cubit".
- Where a machine-readable name is needed (code, data, file paths), use "cubit" instead.
- For the left sidebar, use the logo available at resources/banner.png. Scale it to use approximately as much space as the placeholder.
- For the application icon, replace the Electron logo with the branded one.
- The names "AI Agile", "ai-agile", and any other spellings should not remain anywhere in the UI or the codebase.

## Transition

You must not create any legacy code to read existing saved JSONs. Provide a transition guide instead. This app is pre-alpha and has literally 2 users, nobody will suffer.

## Final remarks

Before implementing:

- Confirm you have read everything.
- Ask any questions required to resolve ambiguities.
- Once satisfied, divide the task into verifiable steps and explain them.
- Wait for confirmation that you can start implementing.

Good luck.
