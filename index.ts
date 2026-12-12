import { Plugin } from "@opencode/plugin"
import { checkGate, gateReason, headSha, isInspection, markInspected } from "./gate.ts"

// An inspection seen here is evidence the gate can read later; a push command never counts.
function observe(tool: string, args: unknown): void {
  const cwd = process.cwd()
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
      // Config-entry options win over the JSON file: ["pkg", { sections: [...] }].
      const sections = (ctx.options as { sections?: unknown } | undefined)?.sections
      await ctx.tool.hook("execute.before", (event) => {
        observe(event.tool, event.input)
        const reason = gateReason(event.tool, event.input)
        if (reason) checkGate(process.cwd(), reason, sections)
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
        observe(input.tool, output.args)
        const reason = gateReason(input.tool, output.args)
        if (reason) checkGate(process.cwd(), reason)
      },
    }
  },
}
