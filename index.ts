import { Plugin } from "@opencode/plugin"
import { callDir, checkGate, gateReason, headSha, isInspection, markInspected, recordReviewRun } from "./gate.ts"

// An inspection seen here is evidence the gate can read later; a push command never counts.
function observe(tool: string, args: unknown, cwd: string): void {
  const sha = headSha(cwd)
  if (!sha) return
  const what = isInspection(tool, args, cwd, sha)
  if (what) markInspected(cwd, sha, what)
}

// The gate only decides; the reviews stay the agent's work.
export default {
  ...Plugin.define({
    id: "push-review-gate",
    async setup(ctx) {
      // Config-entry options win over the JSON file: {"package": …, "options": {"sections": [...]}}.
      const options = (ctx.options ?? {}) as { sections?: unknown; reviewTools?: unknown }
      const sections = options.sections
      const tools = options.reviewTools
      await ctx.tool.hook("execute.before", (event) => {
        const dir = callDir(ctx.location?.directory, event.input)
        observe(event.tool, event.input, dir)
        const reason = gateReason(event.tool, event.input)
        if (reason) checkGate(dir, reason, sections)
      })
      await ctx.tool.hook("execute.after", (event) => {
        if (event.status !== "completed") return
        const dir = callDir(ctx.location?.directory, event.input)
        recordReviewRun(dir, event.tool, event.input, sections, tools)
      })
    },
  }),
  // OpenCode V1 object form.
  async server() {
    return {
      "tool.execute.before": async (
        input: { tool: string },
        output: { args: unknown },
      ) => {
        const dir = callDir(undefined, output.args)
        observe(input.tool, output.args, dir)
        const reason = gateReason(input.tool, output.args)
        if (reason) checkGate(dir, reason)
      },
      "tool.execute.after": async (input: { tool: string; args?: unknown }) => {
        if (input.args === undefined) return
        const dir = callDir(undefined, input.args)
        recordReviewRun(dir, input.tool, input.args)
      },
    }
  },
}
