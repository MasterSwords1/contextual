/**
 * OpenCode plugin entry.
 *
 * This directory is what you point OpenCode at:
 *   "plugins": ["/absolute/path/to/contextual/opencode-plugin"]
 *
 * The entry selects the OpenCode harness before the engine loads (the engine
 * resolves its harness once at module load), then re-exports the V2 plugin.
 * Build the core first: npm run build.
 */
process.env.CONTEXTUAL_HARNESS = "opencode";
const mod = await import("../dist/harness/opencode-plugin.js");
export default mod.default;
