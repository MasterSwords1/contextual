/**
 * The OpenCode harness — PREPARED, NOT IMPLEMENTED.
 *
 * This file declares OpenCode's identity and capabilities so the engine can
 * target it, but deliberately contains no behavior yet: the session adapter
 * throws, and there is no plugin mounting layer in this branch.
 *
 * The mapping to OpenCode's V2 plugin API (for the implementation branch):
 *   tools             ctx.tool.transform          (memory.assert / supersede / query)
 *   commands          ctx.command.transform       (/why /memory /studio)
 *   contextHook       ctx.session.hook("context") (rehydrate once per session)
 *   compactionHook    ctx.session.hook("compaction") + event.result
 *   idleExtraction    ctx.event.subscribe({ types: ["session.idle"] })
 *   session receipts  SessionMessageInfo ids (msg_...) -> "oc:entry:<id>"
 *   workspace         <project>/.opencode/memory
 */
import type { HarnessDefinition } from "./types.js";

export const opencodeHarness: HarnessDefinition = {
  id: "opencode",
  label: "OpenCode",
  prefix: "oc",
  namespace: "https://contextual.project/ns/oc#",
  receiptPrefix: "oc:entry:",
  memoryDir: ".opencode/memory",
  capabilities: {
    tools: true,
    commands: true,
    contextHook: true,
    compactionHook: true,
    idleExtraction: true,
  },
  session: {
    extension: ".json",
    format: "OpenCode SessionMessageInfo[] as JSON",
    parse() {
      throw new Error(
        "the OpenCode harness is prepared but not implemented in this branch: no session adapter yet (see docs/harness-adapters.md)"
      );
    },
  },
};
