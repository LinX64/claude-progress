<img src="./.github/assets/banner.svg" alt="progress, a live plan for Claude Code" width="100%" />

<p align="center">
  <a href="https://github.com/LinX64/claude-progress/actions/workflows/ci.yml"><img alt="CI" src="https://img.shields.io/github/actions/workflow/status/LinX64/claude-progress/ci.yml?branch=master&style=for-the-badge&labelColor=000000&label=CI" /></a>
  <a href="./.claude-plugin/plugin.json"><img alt="Version" src="https://img.shields.io/github/package-json/v/LinX64/claude-progress?filename=.claude-plugin%2Fplugin.json&style=for-the-badge&labelColor=000000&color=D77757" /></a>
  <a href="#install"><img alt="Claude Code plugin marketplace" src="https://img.shields.io/badge/Claude%20Code-plugin%20marketplace-D77757.svg?style=for-the-badge&labelColor=000000" /></a>
  <a href="./LICENSE"><img alt="License: MIT" src="https://img.shields.io/badge/license-MIT-green.svg?style=for-the-badge&labelColor=000000" /></a>
  <a href="https://github.com/sponsors/LinX64"><img alt="Sponsor" src="https://img.shields.io/badge/sponsor-%E2%99%A5-EA4AAA.svg?style=for-the-badge&labelColor=000000" /></a>
</p>

<p align="center"><a href="https://linx64.github.io/claude-progress/">Website</a> · <a href="#install">Install</a> · <a href="https://github.com/sponsors/LinX64">Sponsor</a></p>

# progress

**progress** is a Claude Code mod that turns Claude's work into a live plan you can glance at, so the chat can stay short.
Claude sends its plan to the mod as steps with time estimates. The mod draws them with timers and a progress bar, next to the agents running for it and the state of your machine and repo.

```
/plugin install progress --marketplace LinX64/claude-progress
```

## What you see

<table>
<tr>
<td width="58%"><img src="./.github/assets/pane.svg" alt="The progress pane: the plan with its bar and steps, an open question, running agents and system status" /></td>
<td>

**The pane** (`/progress`) is docked beside the chat.

- **Plan**: the goal, one bar, and every step with its estimate or time taken. A running or blocked step can show a short note
- **Waiting on you**: an open question, failing CI, a hot machine
- **Agents**: subagents and workflows that are running, coloured by model. Finished ones fold into one line. Raw shell commands are never shown
- **System**: git branch, open PRs with CI, load sparkline, Gradle/simulator/emulator counts, connected phone
- **■ Stop** and **✕ Close**, at the top right

</td>
</tr>
</table>

**The band** sits above the prompt: one line, always the same height, with the step track, the running or blocked step and one status chip.

<img src="./.github/assets/band.svg" alt="The band above the prompt: step track, count, estimate and running step" width="70%" />

## How it works

- The mod gives Claude a `plan` tool and a short instruction: for any task with 2 or more steps, send the full step list and update it as each step starts, ends or gets blocked.
- Tool rows are hidden from the transcript, so it shows what changed instead of every command. Failed calls still show.
- The plan comes back after `/clear` in the same folder.
- When a turn over two minutes ends, Claude is blocked or asks you something, or the machine runs hot, you get a notice.

| Command | Does |
| --- | --- |
| `/progress` | Open the pane, and start the mod again after a stop |
| `/progress close` | Close the pane. The band stays |
| `/progress stop` | Turn the mod off: no pane, band, notices or instructions to Claude, and tool rows show again |
| `/heat` | Refresh and print the machine status, and bring the pane up unless you closed or stopped it |

Close and stop are remembered: new sessions start the same way until you run `/progress`.

## Install

At the prompt of a Claude Code terminal session:

```
/plugin install progress --marketplace LinX64/claude-progress
```

Answer `y` to add the marketplace, then pick a scope (the user scope loads it in every session).

From a shell:

```
claude plugin install progress --marketplace LinX64/claude-progress
```

In the desktop app: click **+** next to the prompt box, then **Plugins**, **Add marketplace** with `LinX64/claude-progress`, then **Add plugin**.

## Requirements

- A recent Claude Code that loads hooks-module mods.
- The system lines use macOS shell tools (`pmset`, `sysctl`, `ps`, `pgrep`, `nc`). They also use `gh`, `git` and `adb` when they are installed, and leave out what they cannot read.

## Develop

```bash
git clone https://github.com/LinX64/claude-progress
claude --plugin-dir ./claude-progress   # a session with the mod loaded
claude plugin validate ./claude-progress
claude plugin test ./claude-progress
```

Branches follow git flow: `master` is what the marketplace installs, `develop` is integration. Every change lands through a pull request: features into `develop`, releases from `develop` into `master`. CI runs validate, test and a version check on every push and pull request to either branch. Pushing a `vX.Y.Z` tag publishes the GitHub Release from that version's CHANGELOG section.

## Support

If progress saves you time, you can [sponsor its development](https://github.com/sponsors/LinX64). A star helps others find it too.

## License

[MIT](./LICENSE)
