/**
 * Harness registry. CONTEXTUAL_HARNESS selects one; pi is the default so
 * existing deployments keep working unchanged.
 */
import { opencodeHarness } from "./opencode.js";
import { piHarness } from "./pi.js";
import type { HarnessDefinition } from "./types.js";

export const HARNESSES: Record<string, HarnessDefinition> = {
  [piHarness.id]: piHarness,
  [opencodeHarness.id]: opencodeHarness,
};

export function resolveHarness(id: string = process.env.CONTEXTUAL_HARNESS ?? "pi"): HarnessDefinition {
  const harness = HARNESSES[id];
  if (!harness) {
    throw new Error(`unknown harness "${id}" (known: ${Object.keys(HARNESSES).join(", ")})`);
  }
  return harness;
}

export const activeHarness = (): HarnessDefinition => resolveHarness();

export type { Capabilities, HarnessDefinition, Session, SessionAdapter, SessionEntry, ToolCall } from "./types.js";
