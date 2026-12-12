# progress

A Claude Code mod that draws Claude's work as a live plan beside the chat, instead of long chat text.

- **Band** above the prompt: one line with a step track, done/total, ETA and the running step.
- **Pane** (`/progress`): NEEDS YOU (questions, blocked steps, failing CI, heat), NOW (running step and progress bar), PLAN (steps with ETAs and notes), AGENTS (running subagents and workflows with their model; no raw commands), SYSTEM (load sparkline, Gradle/simulator/emulator counts, open PRs, git branch).
- Gives Claude a `plan` tool and asks it to keep chat replies short.
- `/heat` refreshes the heat status.

The SYSTEM section reads macOS tools (`pmset`, `sysctl`) and, when present, `gh`, `git` and `adb`.

## Install

At the prompt of a Claude Code terminal session:

```
/plugin install progress --marketplace LinX64/claude-progress
```

Answer `y` to add the marketplace, then pick a scope.

From a shell:

```
claude plugin install progress --marketplace LinX64/claude-progress
```

In the desktop app: click + next to the prompt box, then Plugins, Add marketplace with `LinX64/claude-progress`, then Add plugin.
