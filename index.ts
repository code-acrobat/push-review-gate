import { Plugin } from "@opencode/plugin"
import { checkGate, gateReason } from "./gate.ts"

// The gate only decides; the reviews stay the agent's work.
export default {
  ...Plugin.define({
    id: "push-review-gate",
    async setup(ctx) {
      await ctx.tool.hook("execute.before", (event) => {
        const reason = gateReason(event.tool, event.input)
        if (reason) checkGate(process.cwd(), reason)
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
