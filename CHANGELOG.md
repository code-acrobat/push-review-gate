# Changelog

All notable changes to this project are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses
[semantic versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- README recommends the global `~/.config/opencode/AGENTS.md` block, so a
  scratch session knows the rule instead of meeting the gate as an obstacle.


- The change has to have been inspected in the session: the plugin marks
  `.git/review/<sha>.inspected` when a tool call diffs or reads the changed
  files, and the gate refuses a push without it. Survives across sessions.
- The record must name every changed file (`git show --name-only`), not just the
  shortstat: a review that never opened a file cannot list it.
- Triggers widened: flags between `git` and `push` (`git -c … push`) and
  `gh pr create`.

- A `diff: <shortstat>` line in the record, checked against
  `git show --shortstat --format= <sha>`: a record written from memory instead
  of from the diff no longer passes.

### Changed

- Refusal and README say it plainly: the record is the trace of the reviews,
  not a substitute — a written-but-unreviewed record is a process violation the
  gate cannot detect.

- README: one worked example per section — the builtin review prompt, the
  ponytail-review skill, and a personal security-review command — plus a
  complete record.

### Added

- Optional `sections` in `~/.config/opencode/push-review-gate.json`: extra review
  lenses (e.g. a security pass) become required sections; the ponytail verdict
  applies only while `Ponytail` is required.

### Changed

- README rewritten for users (why it exists, install, what it expects); the
  technical map moved to AGENTS.md.

## [0.1.0] - 2026-12-12

### Added

- OpenCode plugin (V1 + V2) that refuses a `git push`, an MCP `host_run`
  carrying one, and a PR/MR creation until `.git/review/<sha>.md` records a
  `## Review` and a `## Ponytail` section with a verdict for the commit being
  pushed.
- `install.sh` for the auto-load plugin dir; npm pin as the recommended path.
