import { Plugin } from "@opencode/plugin"
import { checkGate, gateReason } from "./gate.ts"

// The gate only decides; the reviews stay the agent's work.
export default {
  ...Plugin.define({
    id: "push-review-gate",
    async setup(ctx) {
      // Config-entry options win over the JSON file: ["pkg", { sections: [...] }].
      const sections = (ctx.options as { sections?: unknown } | undefined)?.sections
      await ctx.tool.hook("execute.before", (event) => {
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
        const reason = gateReason(input.tool, output.args)
        if (reason) checkGate(process.cwd(), reason)
      },
    }
  },
}
