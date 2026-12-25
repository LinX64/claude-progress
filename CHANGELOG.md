# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.1.0] - 2026-12-25

### Added

- Close: the `✕ Close` button or `/progress close` closes the pane. It stays closed in new sessions until `/progress`.
- Stop: the `■ Stop` button or `/progress stop` turns the whole mod off: no pane, band, notices, background checks or instructions to Claude, and tool rows show again. It stays off in new sessions until `/progress`.
- `/progress` works while Claude is busy.

### Changed

- Calmer pane: the goal, one progress bar and the steps, with no section headings and nothing shown twice.
- Fewer, shorter texts: long goals, titles, notes and questions are cut, only running and blocked steps show a note, and empty rows are gone.
- Claude is asked for shorter goals, step titles and notes.

## [1.0.0] - 2026-12-12

### Added

- Live plan pane (`/progress`) with NEEDS YOU, NOW, PLAN, AGENTS and SYSTEM sections.
- One-line band above the prompt that shows the current step at a glance.
- `plan` tool that Claude uses to send steps with time estimates.
- AGENTS section shows running subagents and named workflows, coloured by model. Finished ones fold into one line. Raw shell commands are never shown.
- The plan comes back after `/clear` in the same folder.
- `/progress` and `/heat` commands.
- Tool rows are hidden from the transcript, except failed calls.
- Notice when a long turn ends, when Claude is blocked, or when Claude asks something.
- SYSTEM section shows a load sparkline, Gradle, simulator and emulator counts, open PRs with CI status, and the git branch (macOS).

[1.1.0]: https://github.com/LinX64/claude-progress/releases/tag/v1.1.0
[1.0.0]: https://github.com/LinX64/claude-progress/releases/tag/v1.0.0
