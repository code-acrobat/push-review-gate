# push-review-gate

OpenCode plugin (V1 + V2) that refuses a push until the commit being pushed
has a review record — `.git/review/<sha>.md` with a `## Review` and a
`## Ponytail` section and a verdict. It does not review anything; it makes
forgetting visible.

## Contract

`.git/review/<sha>.md` (inside `.git`, so it is never pushed) must contain a
`## Review` section, a `## Ponytail` section, and a ponytail verdict of
`net: -N lines` or `Lean already`. The file is named for the commit, so an
amended commit invalidates it and a stale record cannot be reused.

Refused: a shell `git push`, an MCP `host_run` carrying a push, and a
pull/merge-request creation — any MCP tool whose name ends in
`write_pr_create`, `create_pull_request` or `create_merge_request`, whichever
forge it belongs to. The refusal names the file to write.

## What it expects of your setup

The gate reads a record; two things have to exist in your workflow for that
record to mean anything:

- **a review pass** — whatever your harness uses (`/review`, a reviewer agent, a
  human reading the diff). The gate cannot see it; it only sees the section.
- **the `ponytail` skill set** — its review step is what ends in the
  `net: -N lines` / `Lean already` verdict the gate requires
  ([`@dietrichgebert/ponytail`](https://www.npmjs.com/package/@dietrichgebert/ponytail),
  install it as a skill so `/ponytail-review` exists). Without it, write the
  same one-line verdict yourself; the gate only matches the text.

No other plugins are required: the package has no runtime dependency beyond
OpenCode's own plugin API.

## Install

npm (recommended): add the pin to your opencode config — done.

```json
"plugins": ["@codeacrobat/push-review-gate@0.1.0"]
```

```sh
./install.sh
```

Copies `index.ts` + `gate.ts` to
`~/.config/opencode/plugins/push-review-gate` — the plugins dir auto-loads in
every opencode session, sandboxes included, no config entry needed. Uninstall:
`rm -rf ~/.config/opencode/plugins/push-review-gate`.

Per-project alternative: copy this directory into the project as
`.opencode/plugins/push-review-gate/`; no package.json needed.

## Limits

Deliberate, stated so nobody trusts it further than it goes:

- the push command is matched textually (`git push`), not parsed — a crafted
  command gets past it;
- only OpenCode's tool calls are gated; a push from another shell, another
  harness, or a direct API call is not seen — pair it with a `pre-push` hook
  where the workspace can install one;
- the PR/MR matcher is a name-suffix list; a forge MCP that names its tool
  differently is not gated (the push path still is);
- the verdict is not checked for honesty — a hand-written `Lean already` passes.
  It proves the record exists for that commit, not that the reviews happened.

The shell-side net (a `pre-push` hook) belongs to the workspace that installs
this, not to the package.

## Test

`npm test` (runs `node --experimental-strip-types gate.test.ts`, node >= 22.6).
