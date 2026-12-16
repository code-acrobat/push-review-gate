# push-review-gate

An OpenCode plugin that refuses a push that has not been reviewed. It does not
review anything — it makes forgetting impossible.

## Why this exists

The rule "run the reviews before you push" lives in the workspace's agent
instructions and works fine — until the session is interrupted. A change
request arrives mid-review, the agent follows it, the diff grows, and the push
happens with the review half done or not done at all. It happened twice on the
same day here, once shipping a convenience flag that replaced a configuration
file with something unparsable.

That is not a knowledge problem, it is an attention problem, and attention is
not a thing a paragraph of instructions can fix. So the check is mechanical:
the push fails, and the failure names the file that records the review for
exactly the commit being pushed. Either the review happens, or the push does
not happen.

## What it does

- A `git push` — from the shell or through an MCP command tool — is refused
  unless `.git/review/<sha>.md` exists for the commit being pushed, with a
  `## Review` section, a `## Ponytail` section and a verdict
  (`net: -N lines` or `Lean already`).
- The gate also requires review evidence for that commit:
  `.git/review/<sha>.reviewed`, written when a review tool call (default `task`,
  `subagent`, `delegate`) completes with a `review-gate: <Section>` marker in its
  arguments or when a review command's prelude records it. A hand-written record
  alone is refused.
- Creating a pull or merge request is refused under the same rule.
- The record sits inside `.git/`, so it is never pushed; it is named for the
  commit, so amending invalidates it and a stale record cannot be reused.

When the gate refuses, it prints the exact path to write and what belongs in
it. That is the whole interaction — there is no mode, no flag, no override.

## Install

npm (recommended): add the pin to your opencode config. The entry is a string,
or an object when you pass options — a `[package, options]` array is the
deprecated V1 shape and V2 drops it silently:

```json
"plugins": ["@codeacrobat/push-review-gate@0.2.0"]
```

Without a config entry, copy it into the auto-load plugin dir:

```sh
./install.sh
```

That puts `index.ts`, `gate.ts` and the `package.json` that makes the
directory resolve as a plugin package into
`~/.config/opencode/plugins/push-review-gate`, which loads in every opencode
session, sandboxes included. It loads at startup and on a config reload — a push
made before it loaded is ungated. Uninstall: `rm -rf` that directory.

Per-project alternative: copy this directory into the project as
`.opencode/plugins/push-review-gate/`; no `package.json` needed.

## Producing the sections

The gate reads a file; it never sees the reviews. Each section below is produced
by the review you run — paste its result under that heading in
`.git/review/<sha>.md`.

The record also carries the change's shortstat as a `diff:` line — the gate
computes it and refuses a record whose line does not match. That is what catches
a record written from memory instead of from the diff (it has happened). For a
single commit `git show --shortstat --format= HEAD` prints the line; for a branch
the gate measures the pushed range, `git diff --shortstat <merge-base>..HEAD`
(merge base against the upstream, else `origin/HEAD`, `origin/main`,
`origin/master`), and the refusal names the line it expects.

Section headings are lines: `## Review` matches, `## Reviewer notes` does not,
and the word inside prose does not count either.

### Review evidence

The gate refuses a record until the commit has evidence that a review actually
ran. The plugin writes `.git/review/<sha>.reviewed` when a review tool call
completes (tool names in the `reviewTools` option or config, default `task`,
`subagent`, `delegate`; the arguments must include an explicit
`review-gate: <Section>` marker naming a configured section, e.g.
`review-gate: Review`), and a review command can write the same file in its
prelude. A prelude records when
the command is invoked, before the model runs; the plugin's tool-completion hook
waits for the reviewer to finish. Both V1 and V2 shapes observe completed review
tool calls; V1 reads `sections`/`reviewTools` from the config file. A commit
amended after the review gets a new sha and loses the evidence with it.

```json
{
  "package": "@codeacrobat/push-review-gate@0.2.0",
  "options": {
    "sections": ["Review", "Ponytail", "Security"],
    "reviewTools": ["task", "subagent"]
  }
}
```

### `## Review` — a correctness pass

Run `/review` (the builtin prompt; it reviews the uncommitted diff, or a
`commit`, `branch` or `pr` you pass to it), or ask a reviewer agent for the same
in your own words. Then:

```markdown
## Review
- `bin/run.sh:42` — `$path` unquoted, a space in the path splits the loop. Fixed.
- `bin/run.sh:60` — error branch returns 0. Fixed.
No other findings.
diff: 2 files changed, 45 insertions(+), 12 deletions(-)
```

### `## Ponytail` — the shrink review

Run `/ponytail-review`, the skill from
[`@dietrichgebert/ponytail`](https://www.npmjs.com/package/@dietrichgebert/ponytail).
It looks for what can be deleted, reused or shrunk and ends in a net line count:

```markdown
## Ponytail
- `lib/format.sh:12-30` — reimplements `printf '%(%Y-%m-%d)T'`. 18 lines gone.
- `lib/format.sh:44` — helper with one caller, inlined.
net: -18 lines
diff: 2 files changed, 45 insertions(+), 12 deletions(-)
```

Nothing to cut reads `Lean already.` — the gate accepts either.

### `## Security` — a lens of your own

Your personal security review is a command file (`.opencode/commands/security-review.md`)
or a `commands` entry in your opencode config — adapted from Claude Code's
security-review guidance, and it stays yours:

```markdown
---
description: Review pending branch changes for high-confidence security vulnerabilities
---

You are a senior security engineer conducting a focused review of the changes on this branch.

First inspect the repository status and identify the branch's diff against its merge base with origin/HEAD. Review the complete diff and relevant surrounding code. Focus only on security vulnerabilities introduced by these changes — not general code quality or pre-existing issues.

Look for concrete, exploitable issues such as injection, authentication or authorization flaws, unsafe deserialization or code execution, path traversal, XSS, cryptographic failures, and security-relevant data exposure.

Be conservative:
- Report only findings with a clear, plausible exploit path and high confidence.
- Exclude denial of service, resource exhaustion, rate limiting, outdated dependencies, and theoretical hardening concerns.
- Do not report a pattern just because it might be unsafe; trace how attacker-controlled input reaches the vulnerable behavior.
- Do not modify files or attempt to exploit the code.

For each finding, include severity, file and line, the vulnerable behavior, a realistic exploit scenario, and a concrete fix. If you find no qualifying issues, say so.

Use these commands only to inspect the changes (origin/HEAD self-heals to the remote's actual default branch):
!`git symbolic-ref -q refs/remotes/origin/HEAD >/dev/null || git remote set-head origin --auto >/dev/null; git status --short; git diff --name-only $(git merge-base HEAD origin/HEAD)..HEAD; git diff $(git merge-base HEAD origin/HEAD)..HEAD`
```

Run `/security-review` and paste what it says:

```markdown
## Security
No qualifying findings. The new path handling rejects `..` before the fs call.
diff: 2 files changed, 45 insertions(+), 12 deletions(-)
```

Declare the lens so the gate demands it (see below), then a complete record
looks like this:

```markdown
## Review
- `bin/run.sh:42` — quoted; no other findings.

## Ponytail
net: -18 lines

## Security
No qualifying findings.

diff: 2 files changed, 45 insertions(+), 12 deletions(-)
```

## Tell the agent, in every session

The plugin can only refuse; it cannot know why you push. The rule that makes it
useful belongs where every session reads it — opencode loads
`~/.config/opencode/AGENTS.md` globally, before any workspace file. Drop this
in there:

```markdown
# AGENTS.md — global

Applies to every session, scratch directories included.

## Review before a push

- Review the diff — a correctness/robustness pass, then the ponytail review — fix
  what they find, repeat until an iteration finds nothing.
- Run each lens through a review tool call carrying `review-gate: <Section>` (or
  a review command whose prelude records it) so the gate sees
  `.git/review/<HEAD>.reviewed`; an amended commit needs a fresh review.
- Then write `.git/review/<HEAD>.md`: `## Review`, `## Ponytail` and the verdict
  (`net: -N lines` or `Lean already`) as heading lines, a `diff:` line with the
  change's shortstat (`git show --shortstat --format= HEAD`, or the pushed range
  on a branch), and every changed file named as its own path.
- `push-review-gate` refuses a push without that record and review evidence for
  the commit, and only once the change was inspected (`git diff`, or reading the
  files) — look first, write second.
- The record is the trace, not a substitute: never write it from memory; if you
  skipped a review, say so.
- The lenses in force are the plugin entry's `sections`; a lens may have a command
  in your config — follow its instructions.
- Privacy lens: a repository for one employer or customer mentions no other's
  internals; a public repository mentions no internals at all — generalize or
  anonymize what an internal source contributed, and use invented test data.
```

Without it, a session outside your workspace (a scratch repo, a `/tmp` test) has
no reason to review and meets the gate as an obstacle instead of a reminder.

### `## Privacy` — what the change carries across boundaries

A privacy lens, not a compliance form: does this diff carry detail from somewhere
it does not belong?

```markdown
## Privacy
No cross-context data. The error message was generalized; the fixture uses
invented names (acme-style), no customer or incident data copied.
```

What to look for: identifiers and hostnames from another employer or customer, a
ticket id pasted from an internal tracker, test fixtures that mirror real data,
screenshots and logs that name people. In a public repository: none of it, ever —
generalize or anonymize what an internal source contributed, and shrink a fixture
to the fields the test needs.

## Adding a review of your own

The two standard sections are the default; a lens you use regularly (a security
review, an accessibility pass) is one entry away. If the plugin is pinned in
your config, pass the list right there:

```json
"plugins": [
  {
    "package": "@codeacrobat/push-review-gate@0.2.0",
    "options": { "sections": ["Review", "Ponytail", "Security"] }
  }
]
```

Without a config entry (the `install.sh` copy), the same list lives in
`~/.config/opencode/push-review-gate.json`:

```json
{ "sections": ["Review", "Ponytail", "Security"] }
```

Config-entry options win over the file; both are read at check time, so a change
needs no reinstall. From then on the record needs a `## Security` section as
well, and the refusal names it. The ponytail verdict (`net: -N lines` /
`Lean already`) is expected whenever `Ponytail` is in the list — drop it from the
list if you do not run that review, and no verdict is required. The gate never
looks up how the section was produced, so a command of your own is fine.

## When `.git` is read-only

Some sandboxes mount `.git` read-only (Docker-based ones usually do, while
deny-rule sandboxes pin only `config` and `hooks`). When `.git/review` cannot be
written, the plugin uses `<repo>/.review/` instead — same file names, same
checks — and refuses to use it until git ignores it, because a record must never
be committed:

```sh
echo '.review/' >> .gitignore
```

The refusal tells you exactly that. Nothing else changes; the record, its
inspection marker and its review-evidence marker move together.

## Limits

Stated so nobody trusts it further than it goes:

- the push command is matched textually; a crafted command gets past it;
- only OpenCode's tool calls are seen — a push from another shell, another
  harness or a direct API call is not gated (pair it with a `pre-push` hook if
  your workspace can install one);
- the verdict is not checked for honesty: the gate proves the record and a
  review-run marker exist for that commit, not that the review was thorough. A
  casual agent can no longer pass by writing only the record, but a determined
  one can still forge the marker — this is a forgetfulness/casual-shortcut gate,
  not a sandbox.

## License

MIT — see [LICENSE](LICENSE). The technical map is in [AGENTS.md](AGENTS.md).
