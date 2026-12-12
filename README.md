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
- Creating a pull or merge request is refused under the same rule.
- The record sits inside `.git/`, so it is never pushed; it is named for the
  commit, so amending invalidates it and a stale record cannot be reused.

When the gate refuses, it prints the exact path to write and what belongs in
it. That is the whole interaction — there is no mode, no flag, no override.

## Install

npm (recommended): add the pin to your opencode config.

```json
"plugins": ["@codeacrobat/push-review-gate@0.1.0"]
```

Without a config entry, copy it into the auto-load plugin dir:

```sh
./install.sh
```

That puts `index.ts`, `gate.ts` and the `package.json` that makes the
directory resolve as a plugin package into
`~/.config/opencode/plugins/push-review-gate`, which loads in every opencode
session, sandboxes included. It takes effect in the **next** session — plugins
load at start, so a session that is already running keeps pushing ungated.
Uninstall: `rm -rf` that directory.

Per-project alternative: copy this directory into the project as
`.opencode/plugins/push-review-gate/`; no `package.json` needed.

## What it expects of your setup

The gate reads a record for exactly two reviews, and both are standard,
publicly known ones:

- **a review pass** — the harness's builtin review prompt, a reviewer agent, or
  you reading the diff. The gate cannot see that it happened; it only sees the
  section in the file.
- **the ponytail review** — the skill set from
  [`@dietrichgebert/ponytail`](https://www.npmjs.com/package/@dietrichgebert/ponytail),
  whose review is what ends in the `net: -N lines` / `Lean already` verdict the
  gate looks for. If you do not use it, write the same one-line verdict
  yourself.

Nothing else is expected or recognised: a personal or team-specific review
command is neither required nor looked up, and the gate never checks which tool
produced the text. No other plugin is required either.

## Adding a review of your own

The two standard sections are the default; a lens you use regularly (a security
review, an accessibility pass) is one entry away. If the plugin is pinned in
your config, pass the list right there:

```json
"plugins": [["@codeacrobat/push-review-gate@0.1.0", { "sections": ["Review", "Ponytail", "Security"] }]]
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

## Limits

Stated so nobody trusts it further than it goes:

- the push command is matched textually; a crafted command gets past it;
- only OpenCode's tool calls are seen — a push from another shell, another
  harness or a direct API call is not gated (pair it with a `pre-push` hook if
  your workspace can install one);
- the verdict is not checked for honesty: the gate proves the record exists for
  that commit, not that the reviews were any good.

## License

MIT — see [LICENSE](LICENSE). The technical map is in [AGENTS.md](AGENTS.md).
