# Changelog

All notable changes to this project are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses
[semantic versioning](https://semver.org/spec/v2.0.0.html).

## [0.2.0] - 2026-12-16

### Added

- Review evidence: the gate refuses a record until `<sha>.reviewed` exists under
  the review directory. The plugin writes it when a completed review tool call
  (`reviewTools`, default `task`, `subagent`, `delegate`) carries a
  `review-gate: <Section>` marker; a review command can write it from its prelude.
  Hand-written records alone no longer pass, so existing records need a fresh
  review run after upgrading.

## [0.1.7] - 2026-12-14

### Fixed

- Section headings had to be lines: `refusal()` used a substring match, so a
  record carrying only `## Reviewer notes` satisfied `## Review`, and the word in
  prose or a quoted instruction counted too.
- The push trigger fired on commands that merely mention the word:
  `git commit -m 'fix push'`, `git log --grep=push` and `git branch push-fix` were
  refused as pushes. It now reads the subcommand after `git` — skipping value
  flags — so wrapped forms (`env git push`, `bash -c 'git push'`) still match.
- A changed `a.ts` counted as named when the record mentioned `data.ts`, and a
  `Read` of `xb.txt` marked the change as inspected. Paths now match as their own
  token, reads by resolved path, and a command that only contains the path inside
  another word no longer sets the marker.
- A branch with several commits was gated on its tip only: the `diff:` line and
  the named files came from `git show HEAD`. Both now cover the pushed range
  against the merge base (upstream, else `origin/HEAD`, `origin/main`,
  `origin/master`), falling back to the single commit when no base is known.

Reported from a Claude Code port of the gate that hit each case while reading the
source; each one now has a test.

## [0.1.6] - 2026-12-14

### Fixed

- The gate read its repository from the server's `process.cwd()`, not from the
  tool call. A session started in a directory that is not a repository (a
  workspace holding checkouts, for example) therefore never gated anything:
  `git push` and `gh pr create` went through unreviewed. It now resolves the
  call's directory — `workdir`/`cwd`, a leading `cd <dir>`, else the session
  location.

### Changed

- The README and `AGENTS.md` document the V2 options shape
  (`{"package": …, "options": {"sections": […]}}`); the `[package, options]`
  array is the deprecated V1 form, which V2 drops silently — following the old
  example left the plugin unloaded.

## [0.1.5] - 2026-12-12

### Added

- A fallback record directory: when `.git/review` is read-only (a sandbox that
  mounts `.git` read-only), the record and its inspection marker live in
  `<repo>/.review`, which must be gitignored — the gate refuses until it is.

## [0.1.4] - 2026-12-12

### Added

- A worked `## Privacy` lens: what a change carries across context boundaries —
  another employer's or customer's internals, ticket ids from internal trackers,
  real data in fixtures, people in logs. The README's global-rule snippet states
  the rule: one context's internals never appear in another's repository, and a
  public one carries none.

## [0.1.3] - 2026-12-12

### Fixed

- A read-only `.git/review` (a sandbox profile that pins it, a foreign checkout)
  is now reported as "not writable here" instead of looking like a missing
  record or a missing inspection — the failure names the directory instead of
  sending the agent in circles.

## [0.1.2] - 2026-12-12

### Fixed

- The record and its inspection marker resolve to the repository root, so a
  session started in a subdirectory writes and reads the same record as one at
  the top — no nested `.git/review` that the gate would never find.

## [0.1.1] - 2026-12-12

### Fixed

- The release skips the publish step when that version is already on npm, so a
  bootstrap publish by hand and the tag no longer collide; the GitHub release is
  still created either way.

## [0.1.0] - 2026-12-12

### Added

- OpenCode plugin (V1 + V2) that refuses a `git push` (any tool carrying the
  command, `git -c … push` included), a `gh pr create`, and an MCP PR/MR-create
  tool until `.git/review/<sha>.md` records the reviews for the commit being
  pushed.
- The record contract: a `## Review` and a `## Ponytail` section, the ponytail
  verdict (`net: -N lines` / `Lean already`), a `diff:` line with the commit's
  shortstat, and every changed file named — each checked against the commit, so
  a record written from memory cannot pass.
- Inspection evidence: the plugin marks `.git/review/<sha>.inspected` when a
  tool call diffs or reads the changed files, and the gate refuses a push
  without it; the marker survives across sessions and dies with an amend.
- Optional lenses: `sections` in `~/.config/opencode/push-review-gate.json` or in
  the plugin's config entry; the ponytail verdict applies only while `Ponytail`
  is required.
- `install.sh` for the auto-load plugin dir; the npm pin as the recommended path.

### Changed

- npm publication uses trusted publishing (OIDC) with provenance; no
  `NPM_TOKEN` secret to create, rotate or lose.
