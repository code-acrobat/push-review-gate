import assert from "node:assert/strict"
import * as fs from "node:fs"
import * as os from "node:os"
import * as path from "node:path"
import { execFileSync } from "node:child_process"
import { checkGate, gateReason, headSha, refusal } from "./gate.ts"

const repo = (): string => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "prg-"))
  execFileSync("git", ["init", "-q"], { cwd: dir })
  execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", "commit", "-q", "--allow-empty", "-m", "x"], { cwd: dir })
  return dir
}

const record = (dir: string, sha: string, body: string): void => {
  fs.mkdirSync(path.join(dir, ".git", "review"), { recursive: true })
  fs.writeFileSync(path.join(dir, ".git", "review", `${sha}.md`), body)
}

// 1. no record: refused, and the refusal names the file
{
  const dir = repo()
  const sha = headSha(dir)!
  assert.match(refusal(dir, sha)!, /missing/)
  assert.throws(() => checkGate(dir, "git push"), /push-review-gate/)
}

// 2. complete record passes; a missing section and a missing verdict each refuse
{
  const dir = repo()
  const sha = headSha(dir)!
  record(dir, sha, "## Review\nall good\n\n## Ponytail\nnet: -3 lines\n")
  assert.doesNotThrow(() => checkGate(dir, "git push"))
  record(dir, sha, "## Review\nonly one\n")
  assert.match(refusal(dir, sha)!, /Ponytail/)
  record(dir, sha, "## Review\nx\n## Ponytail\nlooks fine\n")
  assert.match(refusal(dir, sha)!, /verdict/)
  assert.doesNotThrow(() => {
    record(dir, sha, "## Review\nx\n## Ponytail\nLean already. Ship.\n")
    checkGate(dir, "git push")
  })
}

// 3. a record for another commit is stale, never reused
{
  const dir = repo()
  record(dir, headSha(dir)!, "## Review\nx\n## Ponytail\nLean already\n")
  assert.match(refusal(dir, "0".repeat(40))!, /missing/)
}

// 4. outside a repository, and with no commit yet, there is nothing to gate
{
  assert.doesNotThrow(() => checkGate(fs.mkdtempSync(path.join(os.tmpdir(), "prg-norepo-")), "git push"))
}

// 5. only pushes and pull-request creation are gated
assert.equal(gateReason("bash", { command: "git push origin HEAD" }), "bash")
assert.equal(gateReason("shell", { command: "git push" }), "shell")
assert.equal(gateReason("some-mcp_host_run", { command: "cd repo && git push" }), "some-mcp_host_run")
assert.equal(gateReason("bash", { command: "git status" }), undefined)
assert.equal(gateReason("edit", { path: "a.md", content: "git push is a command" }), undefined)
assert.equal(gateReason("forge-mcp_write_pr_create", {}), "pull/merge request create")
assert.equal(gateReason("github_create_pull_request", {}), "pull/merge request create")
assert.equal(gateReason("gitlab_create_merge_request", {}), "pull/merge request create")

console.log("gate.test.ts: all checks passed")
