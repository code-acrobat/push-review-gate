# Changelog

All notable changes to this project are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses
[semantic versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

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
