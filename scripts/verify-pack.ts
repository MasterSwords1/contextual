/**
 * verify:pack — prove the published artifact works outside this checkout.
 *
 * Packs the package, installs the tarball into a throwaway consumer with
 * production dependencies only, then exercises the two ways OpenCode and the
 * plugin use it:
 *   1. Bun imports the plugin by package name (how OpenCode loads a published plugin).
 *   2. Node runs the CLI the plugin spawns (Comunica cannot run under Bun).
 *
 * Run: npm run verify:pack  (needs npm, bun and node on PATH)
 */
import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const pkg = JSON.parse(readFileSync(path.join(root, "package.json"), "utf8"));
const tmp = mkdtempSync(path.join(os.tmpdir(), "contextual-pack-"));
const consumer = path.join(tmp, "consumer");

// npx injects its own npm_config_* flags (e.g. the user's allow-scripts policy
// as an env-layer override) and the invoking project's prefix. A child npm in
// another directory must discover config from that directory instead.
const env: NodeJS.ProcessEnv = { ...process.env };
for (const k of Object.keys(env)) {
  if (k === "npm_command" || k.startsWith("npm_config_") || k.startsWith("npm_package_") || k.startsWith("npm_lifecycle_")) {
    delete env[k];
  }
}

const run = (cmd: string, args: string[], cwd: string) =>
  execFileSync(cmd, args, { cwd, env, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();

let failed = false;
const check = (name: string, ok: boolean, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? ` — ${detail}` : ""}`);
  if (!ok) failed = true;
};

try {
  mkdirSync(consumer);
  writeFileSync(path.join(consumer, "package.json"), JSON.stringify({ name: "contextual-pack-consumer", private: true, type: "module" }));

  run("npm", ["pack", "--pack-destination", tmp], root);
  const tarball = path.join(tmp, readdirSync(tmp).find((f) => f.endsWith(".tgz"))!);
  run("npm", ["install", "--omit=dev", "--no-audit", "--no-fund", "--prefer-offline", tarball], consumer);

  const installed = path.join(consumer, "node_modules", pkg.name);
  // Resolve from the installed package so hoisting or nesting both count.
  const resolved = run("bun", ["-e", `console.log(import.meta.resolve("@opencode/plugin"))`], installed);
  check("production install brings @opencode/plugin", resolved.includes("@opencode/plugin"), resolved);

  const loaded = run(
    "bun",
    [
      "-e",
      `const m = await import(${JSON.stringify(pkg.name)}); const p = m.default; if (!p || typeof p.setup !== "function") process.exit(1); console.log(JSON.stringify({ id: p.id }));`,
    ],
    consumer
  );
  check(`${pkg.name} resolves as an OpenCode plugin under Bun`, JSON.parse(loaded).id === "contextual", loaded);

  const cliOut = run(
    "node",
    [path.join(installed, "dist", "cli.js"), "knowledge", "--json", "--dir", path.join(tmp, "memory")],
    consumer
  );
  check("spawned Node CLI runs from the installed package", cliOut === "[]", cliOut);
} catch (e: any) {
  console.error(`${e.message ?? e}\n${String(e.stderr ?? "").slice(0, 600)}`);
  failed = true;
} finally {
  rmSync(tmp, { recursive: true, force: true });
}

console.log(failed ? "\nVERIFY PACK FAILED" : "\nVERIFY PACK PASSED");
process.exit(failed ? 1 : 0);
