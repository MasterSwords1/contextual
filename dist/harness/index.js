/**
 * Harness registry. CONTEXTUAL_HARNESS selects one; pi is the default so
 * existing deployments keep working unchanged.
 */
import { opencodeHarness } from "./opencode.js";
import { piHarness } from "./pi.js";
export const HARNESSES = {
    [piHarness.id]: piHarness,
    [opencodeHarness.id]: opencodeHarness,
};
export function resolveHarness(id = process.env.CONTEXTUAL_HARNESS ?? "pi") {
    const harness = HARNESSES[id];
    if (!harness) {
        throw new Error(`unknown harness "${id}" (known: ${Object.keys(HARNESSES).join(", ")})`);
    }
    return harness;
}
export const activeHarness = () => resolveHarness();
