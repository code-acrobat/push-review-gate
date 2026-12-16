import assert from "node:assert/strict"
import * as fs from "node:fs"
import * as os from "node:os"
import * as path from "node:path"
import { execFileSync } from "node:child_process"
import { callDir, changedFiles, checkGate, recordReviewRun, diffLine, fallbackIgnored, gateReason, hasSection, headSha, inspected, isInspection, isPush, isReviewRun, markInspected, markReviewed, namesFile, pushBase, refusal, requiredSections, reviewTools } from "./gate.ts"

// No ambient config for the default scenarios.
const neutral = fs.mkdtempSync(path.join(os.tmpdir(), "prg-cfg-"))
process.env.XDG_CONFIG_HOME = neutral

const repo = (): string => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "prg-"))
  execFileSync("git", ["init", "-q"], { cwd: dir })
  execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", "commit", "-q", "--allow-empty", "-m", "x"], { cwd: dir })
  return dir
}

const record = (dir: string, sha: string, body: string, evidence = true): void => {
  fs.mkdirSync(path.join(dir, ".git", "review"), { recursive: true })
  fs.writeFileSync(path.join(dir, ".git", "review", `${sha}.md`), body)
  if (evidence) markReviewed(dir, sha, "test")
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

function configWith(sections: string[]): void {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "prg-cfg-"))
  fs.mkdirSync(path.join(home, "opencode"), { recursive: true })
  fs.writeFileSync(path.join(home, "opencode", "push-review-gate.json"), JSON.stringify({ sections }))
  process.env.XDG_CONFIG_HOME = home
}

// 6. a lens of your own is required once configured, next to the standard pair
{
  const dir = repo()
  const sha = headSha(dir)!
  record(dir, sha, "## Review\nx\n## Ponytail\nLean already\n")
  configWith(["Review", "Ponytail", "Security"])
  assert.deepEqual(requiredSections(), ["Review", "Ponytail", "Security"])
  assert.match(refusal(dir, sha)!, /'## Security'/)
  record(dir, sha, "## Review\nx\n## Ponytail\nLean already\n## Security\nno findings\n")
  assert.equal(refusal(dir, sha), undefined)
}

// 7. without Ponytail in the list, no verdict is expected
{
  const dir = repo()
  const sha = headSha(dir)!
  configWith(["## Review", "Security"])
  assert.deepEqual(requiredSections(), ["Review", "Security"])
  record(dir, sha, "## Review\nx\n## Security\nno findings\n")
  assert.equal(refusal(dir, sha), undefined)
  record(dir, sha, "## Review\nx\n")
  assert.match(refusal(dir, sha)!, /'## Security'/)
  process.env.XDG_CONFIG_HOME = neutral
}

// 8. config-entry options win over the JSON file
{
  const dir = repo()
  const sha = headSha(dir)!
  process.env.XDG_CONFIG_HOME = neutral
  assert.deepEqual(requiredSections(["Review", "Security"]), ["Review", "Security"])
  record(dir, sha, "## Review\nx\n## Ponytail\nLean already\n")
  assert.match(refusal(dir, sha, ["Review", "Security"])!, /'## Security'/)
  record(dir, sha, "## Review\nx\n## Security\nno findings\n")
  assert.equal(refusal(dir, sha, ["Review", "Security"]), undefined)
}

// 9. a record must name the commit's shortstat, so it cannot be written from memory
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "prg-diff-"))
  execFileSync("git", ["init", "-q"], { cwd: dir })
  fs.writeFileSync(path.join(dir, "a.txt"), "x\n")
  execFileSync("git", ["add", "."], { cwd: dir })
  execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", "commit", "-q", "-m", "add a"], { cwd: dir })
  const sha = headSha(dir)!
  const stat = execFileSync("git", ["show", "--shortstat", "--format=", sha], { cwd: dir, encoding: "utf8" }).trim().replace(/\s+/g, " ")
  record(dir, sha, "## Review\nx\n## Ponytail\nLean already\n")
  assert.match(refusal(dir, sha)!, /diff: /)
  record(dir, sha, `## Review\nx\n## Ponytail\nLean already\ndiff: ${stat}\n`)
  assert.match(refusal(dir, sha)!, /does not name 1 changed file/)
  record(dir, sha, `## Review\na.txt: fine\n## Ponytail\nLean already\ndiff: ${stat}\n`)
  assert.match(refusal(dir, sha)!, /nothing has looked at this change/)
  markInspected(dir, sha, "test")
  assert.equal(refusal(dir, sha), undefined)
}

// 10. inspections: a push command never counts, reading the change does
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "prg-insp-"))
  execFileSync("git", ["init", "-q"], { cwd: dir })
  fs.writeFileSync(path.join(dir, "b.txt"), "y\n")
  execFileSync("git", ["add", "."], { cwd: dir })
  execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", "commit", "-q", "-m", "add b"], { cwd: dir })
  const sha = headSha(dir)!
  assert.equal(inspected(dir, sha), false)
  assert.equal(isInspection("shell", { command: "git push origin x" }, dir, sha), undefined)
  assert.equal(isInspection("shell", { command: "git add b.txt && git commit -m x && git push" }, dir, sha), undefined)
  assert.equal(isInspection("shell", { command: "git diff HEAD~1" }, dir, sha), "git")
  assert.equal(isInspection("read", { path: `${dir}/b.txt` }, dir, sha), "read")
  markInspected(dir, sha, "test")
  assert.equal(inspected(dir, sha), true)
}

// 11. a session in a subdirectory uses the repository's record, not a nested .git
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "prg-sub-"))
  execFileSync("git", ["init", "-q"], { cwd: dir })
  fs.mkdirSync(path.join(dir, "sub"))
  fs.writeFileSync(path.join(dir, "sub", "c.txt"), "z\n")
  execFileSync("git", ["add", "."], { cwd: dir })
  execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", "commit", "-q", "-m", "add c"], { cwd: dir })
  const sha = headSha(dir)!
  const sub = path.join(dir, "sub")
  assert.match(refusal(sub, sha)!, new RegExp(`${dir}/\\.git/review/`))
  markInspected(sub, sha, "test")
  assert.equal(inspected(dir, sha), true)
}

// 12. a read-only .git/review falls back to .review, which must be gitignored first
{
  const dir = repo()
  const rd = path.join(dir, ".git", "review")
  fs.mkdirSync(rd, { recursive: true })
  fs.chmodSync(rd, 0o500)
  const sha = headSha(dir)!
  assert.match(refusal(dir, sha)!, /add '\.review' to \.gitignore/)

  fs.writeFileSync(path.join(dir, ".gitignore"), ".review/\n")
  assert.equal(fallbackIgnored(dir), true)
  fs.mkdirSync(path.join(dir, ".review"), { recursive: true })
  fs.writeFileSync(path.join(dir, ".review", `${sha}.md`), "## Review\nx\n## Ponytail\nLean already\n")
  markReviewed(dir, sha, "test")
  assert.equal(refusal(dir, sha), undefined)
  markInspected(dir, sha, "test")
  assert.equal(inspected(dir, sha), true)
  assert.match(fs.readFileSync(path.join(dir, ".review", `${sha}.inspected`), "utf8"), /test/)
  assert.match(fs.readFileSync(path.join(dir, ".review", `${sha}.reviewed`), "utf8"), new RegExp(sha))

  fs.chmodSync(rd, 0o700)
}

// The call's directory decides which repository the gate reads: a session whose location is no repo must still find the one the command works in.
{
  const home = process.env.HOME ?? ""
  assert.equal(callDir("/w", { workdir: "/w/lib" }), "/w/lib")
  assert.equal(callDir("/w", { cwd: "app" }), path.resolve("/w", "app"))
  assert.equal(callDir("/w", { command: "cd /w/lib && git push" }), "/w/lib")
  assert.equal(callDir("/w", { command: "cd 'sp ace' && git push" }), path.resolve("/w", "sp ace"))
  assert.equal(callDir("/w", { command: "cd ~/repo && git push" }), path.join(home, "repo"))
  assert.equal(callDir("/w", { command: "cd repo1; git status" }), path.resolve("/w", "repo1"))
  assert.equal(callDir("/w", { command: "git push" }), "/w")
  assert.equal(callDir(undefined, { command: "git diff" }), process.cwd())
}

// Feedback from the Claude port: heading lines not substrings, paths as their own tokens, a push not a mention, the whole branch not just its tip.
{
  const dir = repo()
  const sha = headSha(dir)!
  record(dir, sha, "## Reviewer notes\nnothing to see\n\n## Ponytail\nLean already\n")
  assert.match(refusal(dir, sha)!, /lacks '## Review'/)
  record(dir, sha, "## Review\nx\n## Ponytail\nLean already\n")
  assert.equal(hasSection("## Review\nx", "Review"), true)
  assert.equal(hasSection("## Reviewer notes", "Review"), false)
  assert.equal(hasSection("text ## Review", "Review"), false)
  assert.equal(namesFile("files: src/a.ts", "a.ts"), true)
  assert.equal(namesFile("files: data.ts", "a.ts"), false)
  assert.equal(namesFile("files: src/a.ts,", "a.ts"), true)

  assert.equal(isPush("git push"), true)
  assert.equal(isPush("git -C /x push --dry-run"), true)
  assert.equal(isPush("env git push origin main"), true)
  assert.equal(isPush("timeout 30 git push"), true)
  assert.equal(isPush("bash -c 'git push'"), true)
  assert.equal(isPush("git commit -m 'fix push'"), false)
  assert.equal(isPush("git log --grep=push"), false)
  assert.equal(isPush("git branch push-fix"), false)
  assert.equal(isPush("git push helper:main"), true)
}

// A branch is gated as a whole: the merge base against the upstream decides what the record must cover.
{
  const dir = repo()
  fs.writeFileSync(path.join(dir, "a.txt"), "a\n")
  execFileSync("git", ["add", "a.txt"], { cwd: dir })
  execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", "commit", "-qm", "a"], { cwd: dir })
  fs.writeFileSync(path.join(dir, "b.txt"), "b\n")
  execFileSync("git", ["add", "b.txt"], { cwd: dir })
  execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", "commit", "-qm", "b"], { cwd: dir })
  execFileSync("git", ["update-ref", "refs/remotes/origin/main", "HEAD~2"], { cwd: dir })

  const sha = headSha(dir)!
  assert.equal(pushBase(dir, sha), execFileSync("git", ["rev-parse", "HEAD~2"], { cwd: dir, encoding: "utf8" }).trim())
  assert.match(diffLine(dir, sha)!, /2 files changed, 2 insertions/)
  assert.deepEqual(changedFiles(dir, sha).sort(), ["a.txt", "b.txt"])

  record(dir, sha, "## Review\nx\n## Ponytail\nLean already\ndiff: 2 files changed, 2 insertions(+)\nfiles: a.txt\n")
  assert.match(refusal(dir, sha)!, /does not name 1 changed file/)
  assert.equal(isInspection("shell", { command: "echo xb.txt" }, dir, sha), undefined)
  assert.equal(isInspection("shell", { command: "cat b.txt" }, dir, sha), "command")
  assert.equal(isInspection("shell", { command: "git show HEAD" }, dir, sha), "git")
  assert.equal(isInspection("read", { path: path.join(dir, "b.txt") }, dir, sha), "read")
  assert.equal(isInspection("read", { path: path.join(dir, "xb.txt") }, dir, sha), undefined)
}

// Review evidence: a record alone is refused until a review run or command left its marker.
{
  const dir = repo()
  const sha = headSha(dir)!
  record(dir, sha, "## Review\nx\n## Ponytail\nLean already\n", false)
  assert.match(refusal(dir, sha)!, /no review evidence/)
  markReviewed(dir, sha, "test")
  assert.equal(refusal(dir, sha), undefined)

  assert.deepEqual(reviewTools(), ["task", "subagent", "delegate"])
  assert.deepEqual(reviewTools(["MyReviewer"]), ["myreviewer"])
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "prg-tools-"))
  fs.mkdirSync(path.join(home, "opencode"), { recursive: true })
  fs.writeFileSync(path.join(home, "opencode", "push-review-gate.json"), JSON.stringify({ reviewTools: ["MyReviewer"] }))
  process.env.XDG_CONFIG_HOME = home
  assert.deepEqual(reviewTools(), ["myreviewer"])
  process.env.XDG_CONFIG_HOME = neutral
  assert.equal(isReviewRun("task", { prompt: "Please review; review-gate: Security" }, ["Security"], ["task"]), true)
  assert.equal(isReviewRun("task", { prompt: "review-gate: Review\nreview the changes" }, ["Review"], ["task"]), true)
  assert.equal(isReviewRun("task", { prompt: "Fix push-review-gate typo" }, ["Review"], ["task"]), false)
  assert.equal(isReviewRun("bash", { command: "echo review-gate: Security" }, ["Security"], ["task"]), false)
  assert.equal(isReviewRun("task", { prompt: "review-gate: BlastRadius" }, ["BlastRadius"], ["task"]), true)
  assert.equal(isReviewRun("task", { prompt: "review-gate: Other" }, ["Review"], ["task"]), false)
  const nonrepo = fs.mkdtempSync(path.join(os.tmpdir(), "prg-nonrepo-"))
  const target = repo()
  fs.writeFileSync(path.join(target, "a.txt"), "a\n")
  execFileSync("git", ["add", "a.txt"], { cwd: target })
  execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", "commit", "-qm", "a"], { cwd: target })
  recordReviewRun(nonrepo, "task", { prompt: `Review ${target}/a.txt; review-gate: Review` }, ["Review"])
  assert.match(fs.readFileSync(path.join(target, ".git", "review", `${headSha(target)}.reviewed`), "utf8"), new RegExp(headSha(target)!))
  const relativeTarget = repo()
  const rel = path.relative(nonrepo, relativeTarget)
  recordReviewRun(nonrepo, "task", { prompt: `Review ${rel}; review-gate: Review` }, ["Review"])
  assert.match(fs.readFileSync(path.join(relativeTarget, ".git", "review", `${headSha(relativeTarget)}.reviewed`), "utf8"), new RegExp(headSha(relativeTarget)!))
  const untouched = repo()
  recordReviewRun(nonrepo, "task", { prompt: `Fix ${untouched} build` }, ["Review"])
  assert.equal(fs.existsSync(path.join(untouched, ".git", "review", `${headSha(untouched)}.reviewed`)), false)
  record(dir, headSha(dir)!, "## Review\nx\n## Ponytail\nLean already\n")
  fs.writeFileSync(path.join(dir, ".git", "review", `${headSha(dir)}.reviewed`), "")
  assert.match(refusal(dir, headSha(dir)!)!, /no review evidence/)
}

console.log("gate.test.ts: all checks passed")
