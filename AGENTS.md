# AGENTS.md — push-review-gate

Public OpenCode plugin: refuse a push or PR/MR create until the commit being
pushed has a review record. User-facing story in `README.md`; this file is the
technical map.

## Map

| File | Role |
|------|------|
| `index.ts` | Plugin wiring only: both OpenCode shapes — V1 `server()` with tool before/after hooks, V2 `Plugin.define` with `ctx.tool.hook("execute.before"/"execute.after")` — inspection/review markers and `gateReason` then `checkGate`. |
| `gate.ts` | The whole decision: `gateReason(tool, args)`, `checkGate(cwd, trigger)`, inspection and review-evidence markers. Deliberately imports nothing from the harness so the test runs under plain Node. |
| `gate.test.ts` | Assert script, `npm test` (`node --experimental-strip-types`). Covers missing/incomplete/stale records, a good record, non-repos, and the three trigger shapes. |
| `install.sh` | Copies `index.ts`, `gate.ts` and `package.json` into `~/.config/opencode/plugins/push-review-gate`. The directory only loads because opencode resolves a plugin subdirectory as a package — without the `package.json` (`main: ./index.ts`) the directory is discovered and then fails to resolve, silently. |
| `package.json` | npm `@codeacrobat/push-review-gate`, `main: ./index.ts` (consumers are opencode/bun, not plain Node), `files` ships the two `.ts` only, `publishConfig.access: public`. |
| `.github/workflows/ci.yml` | push to `main` + PR: `npm test`. |
| `.github/workflows/release.yml` | tag `v*`: tag = `package.json` version, tests, `npm publish` (`NPM_TOKEN` secret), GitHub release with notes from `CHANGELOG.md`. |
| `.github/dependabot.yml` | weekly grouped github-actions updates, `ci` prefix. |
| `CHANGELOG.md` | Keep-a-Changelog; the release workflow extracts the `## [x.y.z]` section. |

## Contract

`.git/review/<sha>.md`, sha from `git rev-parse HEAD` in the tool call's cwd.
`callDir` resolves that directory from the call's `workdir`/`cwd`, a leading
`cd <dir>` in the command, else the session location — never the server's own
`process.cwd()`, which is no repository and left the gate silently inert.
Inside `.git` on purpose: never pushed, and an amend changes the sha so a stale
record cannot be reused. `reviewDir()` falls back to `<repo>/.review` when
`.git/review` is not writable (read-only `.git` mounts); the fallback is refused
until `git check-ignore .review` passes, because a committed record would be
pushed. Marker and record always live in the same directory. Required sections, in precedence order: the V2 config-entry options
(`ctx.options.sections`, i.e. `{"package": "…", "options": {"sections": [...]}}`), then
`<config>/opencode/push-review-gate.json` (`{"sections": [...]}`), then the
default `Review` + `Ponytail`. Entries may carry a leading `##`. The verdict
`net: -N lines|Lean already` is required only while `Ponytail` is in the list.
Before the record is checked, the gate requires review evidence for the sha:
`<reviewDir>/<sha>.reviewed`, written by `markReviewed` when the plugin observes a
completed review tool call (`reviewTools` option/config, default `task`, `subagent`,
`delegate`; arguments carrying `review-gate: <Section>`) or by a review command
prelude. The record must also contain a `diff: <shortstat>` line equal to the change's
shortstat (whitespace-collapsed) and **name every path** in it. The change is the
pushed range when a base ref is known — `git diff --shortstat <merge-base>..<sha>`
against the upstream, else `origin/HEAD`, `origin/main`, `origin/master` — and the
commit itself otherwise (`git show --shortstat --format= <sha>`), so a branch is
gated as a whole, not only its tip. Paths match as their own token, and section
headings as lines (`^## <name>`; `## Reviewer notes` is not `## Review`). A change
with no shortstat (an empty commit, a merge) has no diff-line requirement. Both
are anti-memory checks: a record written without
looking at the commit cannot match — they prove contact with the change, not
comprehension. Finally, the change must have been inspected: `index.ts` calls
`observe()` on every tool call, and `isInspection` marks `.git/review/<sha>.inspected`
for `git diff|show|blame|log`, a command naming a changed path as its own token, or
a `read` resolving to one (a push command never counts; the file list is cached
per sha). The gate refuses
without the marker; it is a file, so it survives into a later session and dies
with an amend like the record.
Both sources are read at check time, so a change needs no reinstall; the V1
`server()` shape has no options and uses the file.
`headSha` returns nothing outside a repo or before the first commit — then
there is nothing to gate.

## Triggers

- any tool whose argument `command` carries a `git` whose first subcommand is
  `push` — value flags (`-C <dir>`, `-c k=v`, `--git-dir`, …) are skipped, and the
  words are split on shell separators, so `env git push`, `timeout 30 git push`
  and `bash -c 'git push'` all match while `git commit -m 'fix push'`,
  `git log --grep=push` and `git branch push-fix` do not — or contains
  `gh pr create` — the harness calls that tool `bash`, `shell`, `host_run` or
  something else, and the name is not a filter (matching on it is how the first
  version silently missed pushes);
- any tool name ending in `write_pr_create`, `create_pull_request` or
  `create_merge_request` (forge-agnostic on purpose — no employer- or
  forge-specific tool id belongs in this repo).

Textual matching is a deliberate limit, not an oversight: this is a
forgetfulness gate, not a sandbox. Do not turn it into a shell parser; a parser
would still be bypassable and would add false refusals. The same holds for
`callDir`'s `cd`: it reads a literal path, so `cd "$var"` or a helper function
resolves to nothing — harnesses should pass `workdir`, which always wins.

## Companion rule

The README recommends a global `~/.config/opencode/AGENTS.md` (the review rule,
the record contract and the privacy rule) because that file loads in every
session; the plugin alone cannot explain itself outside a workspace. Keep the
README block and that rule in sync when the contract changes — it names the four
requirements and the four lenses.

## Tests and release

`npm test` runs `node --experimental-strip-types gate.test.ts` (node >= 22.6).
CI runs it on push/PR; the release workflow runs it again before publishing.

Release: bump `package.json` and `CHANGELOG.md`, commit, `git tag vX.Y.Z`,
push the tag. The workflow refuses when tag and version disagree, then publishes
with **trusted publishing** (`id-token: write`, `--provenance`) — no token
secret. One-time setup on npmjs.com: package → Settings → Trusted publisher →
GitHub Actions, repository `code-acrobat/push-review-gate`, workflow
`release.yml`, no environment. Until that is saved the publish step answers 401.
A token would be a short-lived fallback, not the plan.

## Conventions

- Keep it generic: no usernames, personal paths, employer hostnames or internal
  tool names — public repository.
- One assertion style: plain `assert` from `node:assert/strict`, numbered
  scenarios, a final `console.log` line.
- Comments: at most one consecutive line, and only for a non-obvious reason.
- No overrides: no `--stamp` helper, no bypass flag. The refusal text is the
  interface.
