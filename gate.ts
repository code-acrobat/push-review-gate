import * as fs from "node:fs"
import * as path from "node:path"
import { execFileSync } from "node:child_process"

const REVIEW = "## Review"
const PONYTAIL = "## Ponytail"
const VERDICT = /(net:\s*-\d+\s*lines|Lean already)/
const PUSH = /\bgit\s+push\b/

// Why a push is refused: the review record for the commit being pushed must exist and be complete.
export function refusal(cwd: string, sha: string): string | undefined {
  const file = path.join(cwd, ".git", "review", `${sha}.md`)
  let text: string
  try {
    text = fs.readFileSync(file, "utf8")
  } catch {
    return `the review record ${file} is missing`
  }
  const lacks = [REVIEW, PONYTAIL].filter((section) => !text.includes(section))
  if (lacks.length > 0) return `${file} lacks ${lacks.join(" and ")}`
  if (!VERDICT.test(text)) return `${file} has no ponytail verdict ('net: -N lines' or 'Lean already')`
  return undefined
}

export function headSha(cwd: string): string | undefined {
  try {
    return execFileSync("git", ["rev-parse", "HEAD"], { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim() || undefined
  } catch {
    return undefined
  }
}

// The gate: not a repository, or no commit yet, is nothing to gate.
export function checkGate(cwd: string, trigger: string): void {
  const sha = headSha(cwd)
  if (!sha) return
  const why = refusal(cwd, sha)
  if (why) {
    throw new Error(
      `push-review-gate: ${why} for ${sha} (trigger: ${trigger}). ` +
        `Run the reviews, then write .git/review/${sha}.md with a '## Review' and a '## Ponytail' section; ` +
        `the ponytail section ends in 'net: -N lines' or 'Lean already'. The file lives in .git, so it is never pushed.`,
    )
  }
}

export function gateReason(tool: string, args: unknown): string | undefined {
  const command = typeof (args as { command?: unknown })?.command === "string" ? (args as { command: string }).command : ""
  // Any tool that runs a shell command — harnesses name it bash, shell, host_run, …; the name is the trigger, not a filter.
  if (PUSH.test(command)) return tool
  // Forge-agnostic: MCP tools that open a PR/MR, whatever the forge calls them.
  if (/(write_pr_create|create_pull_request|create_merge_request)$/.test(tool)) return "pull/merge request create"
  return undefined
}
