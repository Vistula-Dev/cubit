# ai-agile

An Electron application with React and TypeScript

## Recommended IDE Setup

- [VSCode](https://code.visualstudio.com/) + [ESLint](https://marketplace.visualstudio.com/items?itemName=dbaeumer.vscode-eslint) + [Prettier](https://marketplace.visualstudio.com/items?itemName=esbenp.prettier-vscode)

## Project Setup

### Install

```bash
$ pnpm install
```

### Development

```bash
$ pnpm dev
```

### Code quality before pushing

Every `git push` automatically runs `pnpm check` through Husky. The push is
stopped if formatting, linting, TypeScript validation, or tests fail.

```bash
# Run every check that must pass before pushing
$ pnpm check

# Check ESLint only
$ pnpm lint

# Fix ESLint issues that can be fixed automatically
$ pnpm lint --fix

# Check Prettier formatting only
$ pnpm format:check

# Fix Prettier formatting
$ pnpm format

# Check TypeScript only
$ pnpm typecheck

# Run tests only
$ pnpm test
```

ESLint reports the file, line, rule, and problem to fix. Run `pnpm lint --fix`,
then fix any remaining errors manually. Prettier reports unformatted files;
run `pnpm format`. TypeScript reports type errors that must be corrected in the
listed files. Tests report the failing test and assertion. Run `pnpm check`
again before pushing; success means all checks passed.

GitHub Actions runs the same `pnpm check` when a pull request targets `main`
or code is pushed to `main`.

### Build

```bash
# For windows
$ pnpm build:win

# For macOS
$ pnpm build:mac

# For Linux
$ pnpm build:linux
```
