<img src="resources/banner.png" alt="Cubit logo" width="40%" />

---

**Cubit** is an agentic software development platform with built-in ticket management, designed to integrate your human team and your AI agents in one application.

Cubit allows you to connect your existing task management systems, coding agents, and version control, integrating seamlessly into your existing workflows. It offers structured flows for ticket creation and fulfillment, allowing human feedback at each critical point of the process.

## Features

### Structured development

Cubit replicates the standard flow of a coding task: planning, execution, and review. Tasks are managed in separate worktrees. Each step is highly customizable, and the human developer maintains full control of the outcome. Cubit cleanly manages state transitions, so you don't have to worry if the concept evolves as you work.

### Projects

Projects group together tasks in a single repository. Project view allows you to examine the status of all ongoing work. All projects are strongly rooted in Git and automatically support remote repositories. Projects can define automated checks, executed for all changes.

### Idea space

Sometimes you have a vague idea of a great new feature. Cubit offers a separate workspace to research, refine, and make decisions. It tracks findings, accepted decisions, and open questions. Once the scope is established, it splits the idea into reasonably scoped tickets for further development.

### Modular skills

Many Cubit operations are based on agent skills. We provide suggestions of tested skills for each step (Matt Pocock skills and Superpowers). You are free to install the ones you prefer, or write your own.

### Repository integration

Each project is built on top of a Git repository. Cubit automatically detects GitHub remotes, and provides an interface for the relevant operations. Cubit uses GitHub CLI, so everything works without additional authentication.

### Bring your agents

Cubit connects to the coding agents already installed on your machine, with no extra setup. We currently support:

- Codex,
- Claude Code,
- Antigravity,
- OpenCode.

### Task management

Cubit can integrate with your team's task management tools, providing semi-automated two-way synchronization. We currently support:

- ClickUp,
- GitHub Issues.

## Installation

### Pre-built release

We offer pre-built releases for most popular platforms: Windows, Apple (Intel, Apple Silicon), Linux (x86 CPUs). Download the correct binary file from the [Releases](https://github.com/Vistula-Dev/cubit/releases) page and run it to install Cubit.

Use the following table to identify the correct file:

| Platform            | File suffix    |
| ------------------- | -------------- |
| Windows 64-bit      | `win-x64`      |
| Mac (Intel CPU)     | `mac-x64`      |
| Mac (Apple Silicon) | `mac-arm64`    |
| Linux (x86 CPU)     | `linux-x86_64` |

### From source

The source code has a bundled build script. To download the code, use the "Code" button on the top of this page and follow the instructions. To build Cubit, you need Node and a compatible package manager (npm, yarn, pnpm, bun). Dependency installation requires internet access.

Once you download the code, navigate to the directory with the code and execute the following commands:

```
npm install
npm run build
```

If you are using another package manager, substitute it in place of `npm`.

### Updating

Cubit automatically updates when new releases become available.

In the unlikely case of issues, you can download the installer for the new version and run it. Re-installing Cubit does not affect your local data.

## What Cubit is not

### A chatbot interface (ChatGPT, Claude, ...)

Many parts of Cubit are centered around conversations, but it is not intended as an interface for arbitrary discussions.

### A harness (Codex, Claude Code, ...)

Cubit integrates coding agents and skills, but it is not intended for running bare LLMs.

### A task management tool (ClickUp, Jira, ...)

While Cubit contains some task management capabilities, we are currently not planning to introduce advanced features like time management.

### An IDE (Visual Studio, PyCharm, ...)

Cubit allows you to inspect and modify source code, but executing and debugging relies on external tools (similar to editors like VS Code).

## Contributing

We want to support as many workflows as possible, so we appreciate bug reports and feature requests through GitHub Issues. We will work on them as soon as we can, but we cannot guarantee a timeline on non-security patches.

We will generally not accept external pull requests at this stage, but we might incorporate useful solutions.

## Credits

The following people have contributed to Cubit:

- Igor Trujnara ([@itrujnara](https://github.com/itrujnara))
- Mikołaj Kawalec ([@MikolajKawalec](https://github.com/MikolajKawalec))

## Acknowledgements

This project contains sections of code from the following projects:

- [VS Code](https://github.com/microsoft/vscode)
- [T3 Code](https://github.com/pingdotgg/t3code)

All code is used according to the applicable license. We thank the contributors of those projects for their work.
