import * as fs from "node:fs"
import * as path from "node:path"
import { execFileSync } from "node:child_process"

const DEFAULT_SECTIONS = ["Review", "Ponytail"]
const PONYTAIL = "Ponytail"
const VERDICT = /(net:\s*-\d+\s*lines|Lean already)/
const PUSH = /\bgit\b[^|;&]*\bpush\b/

// The sections to require: the standard pair unless the user adds lenses of their own (see README).
export function requiredSections(override?: unknown): string[] {
  if (Array.isArray(override) && override.length > 0 && override.every((s) => typeof s === "string" && s.trim() !== "")) {
    return (override as string[]).map((s) => s.replace(/^#+\s*/, "").trim())
  }
  const home = process.env.XDG_CONFIG_HOME ?? `${process.env.HOME ?? ""}/.config`
  try {
    const parsed = JSON.parse(fs.readFileSync(path.join(home, "opencode", "push-review-gate.json"), "utf8")) as {
      sections?: unknown
    }
    const sections = parsed?.sections
    if (Array.isArray(sections) && sections.length > 0 && sections.every((s) => typeof s === "string" && s.trim() !== "")) {
      return sections.map((s) => (s as string).replace(/^#+\s*/, "").trim())
    }
  } catch {
    // no config, or unreadable: the standard pair
  }
  return DEFAULT_SECTIONS
}

// The commit's shortstat, so the record has to name what was actually reviewed instead of being written from memory.
export function diffLine(cwd: string, sha: string): string | undefined {
  try {
    const stat = execFileSync("git", ["show", "--shortstat", "--format=", sha], { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] })
      .trim()
      .replace(/\s+/g, " ")
    return stat || undefined
  } catch {
    return undefined
  }
}

const filesCache = new Map<string, string[]>()

// Every file the commit touches has to be named in the record: a review that never opened the change cannot list its surface.
export function changedFiles(cwd: string, sha: string): string[] {
  const key = `${cwd} ${sha}`
  const hit = filesCache.get(key)
  if (hit) return hit
  try {
    const files = execFileSync("git", ["show", "--name-only", "--format=", sha], { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] })
      .split("\n")
      .map((line) => line.trim())
      .filter((line) => line !== "")
    filesCache.set(key, files)
    return files
  } catch {
    return []
  }
}

// The plugin writes this when it sees the session inspect the change; the gate only reads it, so it survives into a later session.
function writableDir(dir: string): boolean {
  try {
    fs.mkdirSync(dir, { recursive: true })
    fs.accessSync(dir, fs.constants.W_OK)
    return true
  } catch {
    return false
  }
}

// `.git/review` normally; `<root>/.review` when `.git` is mounted read-only (Docker sandboxes) — that one must be gitignored.
export function reviewDir(cwd: string): string {
  const root = repoRoot(cwd)
  const inGit = path.join(root, ".git", "review")
  return writableDir(inGit) ? inGit : path.join(root, ".review")
}

export function reviewDirWritable(cwd: string): boolean {
  return writableDir(reviewDir(cwd))
}

// The fallback lives in the worktree, so git must ignore it — a committed review record would be pushed.
export function fallbackIgnored(cwd: string): boolean {
  if (reviewDir(cwd) !== path.join(repoRoot(cwd), ".review")) return true
  try {
    execFileSync("git", ["check-ignore", "-q", ".review"], { cwd: repoRoot(cwd), stdio: ["ignore", "ignore", "ignore"] })
    return true
  } catch {
    return false
  }
}

export function markerPath(cwd: string, sha: string): string {
  return path.join(reviewDir(cwd), `${sha}.inspected`)
}

export function inspected(cwd: string, sha: string): boolean {
  try {
    fs.accessSync(markerPath(cwd, sha))
    return true
  } catch {
    return false
  }
}

export function markInspected(cwd: string, sha: string, what: string): void {
  try {
    fs.mkdirSync(reviewDir(cwd), { recursive: true })
    fs.writeFileSync(markerPath(cwd, sha), `${new Date().toISOString()} ${what}\n`)
  } catch {
    // read-only or no repository: the gate reports the missing marker
  }
}

// An inspection is a tool call that looks at the diff or at one of the changed files.
export function isInspection(tool: string, args: unknown, cwd: string, sha: string): string | undefined {
  const a = (args ?? {}) as { command?: unknown; path?: unknown; filePath?: unknown }
  const command = typeof a.command === "string" ? a.command : ""
  if (PUSH.test(command) || /\bgh\s+pr\s+create\b/.test(command)) return undefined
  const files = changedFiles(cwd, sha)
  if (/\bgit\b[^|;&]*\b(diff|show|blame|log)\b/.test(command)) return "git"
  if (command !== "" && files.some((file) => command.includes(file))) return "command"
  const read = typeof a.path === "string" ? a.path : typeof a.filePath === "string" ? a.filePath : ""
  if (read !== "" && files.some((file) => read.endsWith(file))) return "read"
  return undefined
}

// Why a push is refused: the review record for the commit being pushed must exist and be complete.
export function refusal(cwd: string, sha: string, sectionsOverride?: unknown): string | undefined {
  const file = path.join(reviewDir(cwd), `${sha}.md`)
  let text: string
  try {
    text = fs.readFileSync(file, "utf8")
  } catch {
    if (!fallbackIgnored(cwd)) {
      return `the record lives in .review because .git/review is not writable — add '.review' to .gitignore first (it must never be committed)`
    }
    if (!reviewDirWritable(cwd)) {
      return `${reviewDir(cwd)} is not writable here — the record cannot be written`
    }
    return `the review record ${file} is missing`
  }
  const sections = requiredSections(sectionsOverride)
  const lacks = sections.filter((section) => !text.includes(`## ${section}`))
  if (lacks.length > 0) return `${file} lacks ${lacks.map((s) => `'## ${s}'`).join(", ")}`
  if (sections.includes(PONYTAIL) && !VERDICT.test(text)) {
    return `${file} has no ponytail verdict ('net: -N lines' or 'Lean already')`
  }
  const stat = diffLine(cwd, sha)
  if (stat && !text.replace(/\s+/g, " ").includes(`diff: ${stat}`)) {
    return `${file} has no 'diff: ${stat}' line naming what the reviews covered`
  }
  const unnamed = changedFiles(cwd, sha).filter((changed) => !text.includes(changed))
  if (unnamed.length > 0) {
    return `${file} does not name ${unnamed.length} changed file(s): ${unnamed.slice(0, 5).join(", ")}${unnamed.length > 5 ? ", …" : ""}`
  }
  if (changedFiles(cwd, sha).length > 0 && !inspected(cwd, sha)) {
    if (!fallbackIgnored(cwd)) {
      return `the inspection marker lives in .review because .git/review is not writable — add '.review' to .gitignore first`
    }
    if (!reviewDirWritable(cwd)) {
      return `${reviewDir(cwd)} is not writable here — the inspection marker cannot be written`
    }
    return `nothing has looked at this change yet — run 'git diff' or read the changed files (the plugin records it)`
  }
  return undefined
}

// The record lives in the commit's repository, not in whatever subdirectory the session sits in.
export function repoRoot(cwd: string): string {
  try {
    return execFileSync("git", ["rev-parse", "--show-toplevel"], { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim() || cwd
  } catch {
    return cwd
  }
}

export function headSha(cwd: string): string | undefined {
  try {
    return execFileSync("git", ["rev-parse", "HEAD"], { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim() || undefined
  } catch {
    return undefined
  }
}

// The call's directory: workdir/cwd, a leading `cd <dir>`, else the session location — never the server's process.cwd() (no repo there).
export function callDir(location: string | undefined, args: unknown): string {
  const a = (args ?? {}) as { workdir?: unknown; cwd?: unknown; command?: unknown }
  const explicit = [a.workdir, a.cwd].find((v): v is string => typeof v === "string" && v.trim() !== "")
  if (explicit) return path.resolve(location ?? process.cwd(), explicit)
  const command = typeof a.command === "string" ? a.command : ""
  const cd = /(?:^|[;&]\s*)cd\s+("[^"]+"|'[^']+'|[^\s;&|]+)\s*(?:&&|;|\|\|)/.exec(command)
  if (cd) {
    const home = process.env.HOME ?? ""
    const dir = cd[1].replace(/^["']|["']$/g, "")
    const expanded = dir === "~" ? home : dir.startsWith("~/") ? path.join(home, dir.slice(2)) : dir
    if (expanded !== "") return path.resolve(location ?? process.cwd(), expanded)
  }
  return location ?? process.cwd()
}

// The gate: not a repository, or no commit yet, is nothing to gate.
export function checkGate(cwd: string, trigger: string, sectionsOverride?: unknown): void {
  const sha = headSha(cwd)
  if (!sha) return
  const why = refusal(cwd, sha, sectionsOverride)
  if (why) {
    const sections = requiredSections(sectionsOverride)
    const list = sections.map((s) => `'## ${s}'`).join(", ")
    const verdict = sections.includes(PONYTAIL) ? "; the ponytail section ends in 'net: -N lines' or 'Lean already'" : ""
    throw new Error(
      `push-review-gate: ${why} for ${sha} (trigger: ${trigger}). ` +
        `Do the reviews first, then write .git/review/${sha}.md with ${list}${verdict}. The record is the trace of the reviews, not a substitute for them; it lives in .git, so it is never pushed.`,
    )
  }
}

export function gateReason(tool: string, args: unknown): string | undefined {
  const command = typeof (args as { command?: unknown })?.command === "string" ? (args as { command: string }).command : ""
  // Any tool that runs a shell command — harnesses name it bash, shell, host_run, …; the name is the trigger, not a filter.
  if (PUSH.test(command) || /\bgh\s+pr\s+create\b/.test(command)) return tool
  // Forge-agnostic: MCP tools that open a PR/MR, whatever the forge calls them.
  if (/(write_pr_create|create_pull_request|create_merge_request)$/.test(tool)) return "pull/merge request create"
  return undefined
}
