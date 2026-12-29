/**
 * plugin-smoke-opencode: drive the real OpenCode V2 plugin through a mocked context.
 *
 * No server, no model, no API key: setup() registers everything against the
 * same interfaces OpenCode uses, then we execute the registered tools, fire
 * the session hooks and run the slash commands, and check the memory file and
 * the rendered receipts.
 *
 * Run: CONTEXTUAL_HARNESS=opencode npx tsx scripts/plugin-smoke-opencode.ts
 */
import { chmodSync, existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

// The harness is resolved once, when the engine loads. Check the environment
// before importing anything from src/ so a missing variable fails fast instead
// of silently exercising the pi adapter.
if (process.env.CONTEXTUAL_HARNESS !== "opencode") {
  console.error(
    `plugin-smoke-opencode: CONTEXTUAL_HARNESS must be "opencode" before the engine loads ` +
      `(got ${JSON.stringify(process.env.CONTEXTUAL_HARNESS ?? null)}).\n` +
      "Run: CONTEXTUAL_HARNESS=opencode npx tsx scripts/plugin-smoke-opencode.ts"
  );
  process.exit(2);
}

// Deterministic tests: never reach the owner's real Memoria/Notion workspace
// from the smoke script. The dedicated Memoria case below enables a fake CLI.
process.env.CONTEXTUAL_MEMORIA = "off";

const { default: plugin } = await import("../src/harness/opencode-plugin.js");
const { MemStore } = await import("../src/store.js");

const dir = mkdtempSync(path.join(os.tmpdir(), "contextual-plugin-smoke-"));

let failures = 0;
const check = (name: string, ok: boolean, note?: string) => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${note ? ` — ${note}` : ""}`);
  if (!ok) failures++;
};

// ---- mocked OpenCode V2 plugin context -------------------------------------
const tools: any[] = [];
const namespaces: string[] = [];
const commands = new Map<string, any>();
const hooks = new Map<string, (event: any) => Promise<void> | void>();
const synthetic: string[] = [];

const toolEditor = {
  list: () => tools,
  get: (id: string) => tools.find((t) => t.name === id),
  namespace: (ns: { name: string }) => {
    namespaces.push(ns.name);
  },
  add: (tool: any) => {
    tools.push(tool);
  },
  update: () => {},
  remove: () => {},
};

const registration = { dispose: async () => {} };

const ctx: any = {
  options: { memoryDir: dir },
  location: { directory: dir },
  tool: {
    transform: async (cb: (editor: any) => void) => {
      cb(toolEditor);
      return registration;
    },
  },
  command: {
    transform: async (cb: (editor: any) => void) => {
      cb({ add: (command: any) => commands.set(command.name, command) });
      return registration;
    },
  },
  session: {
    hook: async (name: string, callback: (event: any) => Promise<void> | void) => {
      hooks.set(name, callback);
      return registration;
    },
    synthetic: async (input: { text: string }) => {
      synthetic.push(input.text);
    },
    context: async () => [],
  },
  event: {
    // Extraction is off in this run: the generator yields nothing.
    subscribe: async function* () {},
  },
  model: { default: async () => ({ location: {}, data: null }) },
  experimental: { generate: { text: async () => ({ text: "[]" }) } },
};

// ---- setup ----------------------------------------------------------------
const cleanup = await (plugin as any).setup(ctx);

const toolNames = tools.map((t) => t.name);
check(
  "memory tools registered (assert, supersede, query)",
  ["assert", "supersede", "query"].every((n) => toolNames.includes(n)),
  toolNames.join(", ")
);
check("memory namespace declared", namespaces.includes("memory"), namespaces.join(", "));

// ---- memory_assert through the real tool -----------------------------------
const assertTool = tools.find((t) => t.name === "assert");
const assertResult = await assertTool.execute(
  { s: "ex:plugin-smoke", p: "a", o: "mem:Decision" },
  { messageID: "msg_smoke_1", sessionID: "ses_smoke", agent: "build", id: "call_1" }
);
const assertText = String(assertResult?.content?.[0]?.text ?? "");
check("memory_assert returns an oc:entry receipt", assertText.includes("oc:entry:msg_smoke_1"), assertText);
check("memory_assert persisted memory.nq", existsSync(path.join(dir, "memory.nq")));

// ---- memory_supersede through the real tool --------------------------------
const supersedeTool = tools.find((t) => t.name === "supersede");
const supersedeResult = await supersedeTool.execute(
  { by: "ex:plugin-smoke-v2", dead: "ex:plugin-smoke-v1", rationale: "smoke test" },
  { messageID: "msg_smoke_2", sessionID: "ses_smoke", agent: "build", id: "call_2" }
);
const supersedeText = String(supersedeResult?.content?.[0]?.text ?? "");
check(
  "memory_supersede executes",
  supersedeText.includes("superseded by") && supersedeText.includes("oc:entry:msg_smoke_2"),
  supersedeText
);

// ---- memory_query: a SPARQL SELECT over the KB ------------------------------
const queryTool = tools.find((t) => t.name === "query");
const queryResult = await queryTool.execute({
  sparql: "SELECT ?p ?o WHERE { GRAPH ?g { ex:plugin-smoke ?p ?o } }",
});
const queryPayload = JSON.parse(String(queryResult?.content?.[0]?.text ?? "{}"));
const rows: Record<string, string>[] = queryPayload.rows ?? [];
check(
  "memory_query sees the asserted type (full IRIs)",
  rows.some(
    (r) =>
      r.p === "http://www.w3.org/1999/02/22-rdf-syntax-ns#type" &&
      r.o === "https://contextual.project/ns/mem#Decision"
  ),
  JSON.stringify(rows)
);

// ---- context hook: rehydration with receipts -------------------------------
const system: any[] = [];
await hooks.get("context")!({ sessionID: "ses_smoke", agent: "build", system, messages: [], tools: {}, options: {} });
const contextText = String(system[0]?.text ?? "");
check(
  "context hook rehydrates the fact with its receipt",
  system.length === 1 &&
    system[0]?.type === "text" &&
    contextText.includes("<memory-contextual>") &&
    contextText.includes("ex:plugin-smoke") &&
    contextText.includes("oc:entry:msg_smoke_1"),
  contextText.split("\n")[1]
);

// OpenCode's context hook changes only the outgoing request, so every model
// call (tool continuations and later turns) needs the memory block again.
const systemAgain: any[] = [];
await hooks.get("context")!({ sessionID: "ses_smoke", agent: "build", system: systemAgain, messages: [], tools: {}, options: {} });
check(
  "context hook rehydrates on later model calls",
  systemAgain.length === 1 && String(systemAgain[0]?.text ?? "").includes("ex:plugin-smoke"),
  `${systemAgain.length} entries`
);

// A new write invalidates the cached rehydration block on the next model call.
await assertTool.execute(
  { s: "ex:plugin-smoke-late", p: "a", o: "mem:Task" },
  { messageID: "msg_smoke_late", sessionID: "ses_smoke", agent: "build", id: "call_3" }
);
const systemAfterWrite: any[] = [];
await hooks.get("context")!({ sessionID: "ses_smoke", agent: "build", system: systemAfterWrite, messages: [], tools: {}, options: {} });
check(
  "context hook refreshes after a new write",
  systemAfterWrite.length === 1 &&
    String(systemAfterWrite[0]?.text ?? "").includes("ex:plugin-smoke-late") &&
    String(systemAfterWrite[0]?.text ?? "").includes("ex:plugin-smoke"),
  String(systemAfterWrite[0]?.text ?? "").split("\n")[2]
);

// ---- compaction hook: KB-grounded summary ----------------------------------
const compactionEvent: any = { sessionID: "ses_smoke", agent: "build", system: [], messages: [], tools: {}, options: {} };
await hooks.get("compaction")!(compactionEvent);
const summary = String(compactionEvent.result?.summary ?? "");
check(
  "compaction hook sets a KB-grounded summary",
  summary.includes("plugin-smoke") &&
    summary.includes("msg_smoke_1") &&
    compactionEvent.result?.metadata?.source === "contextual-kb",
  summary.split("\n")[1]
);

// ---- /why and /memory commands ---------------------------------------------
await commands.get("why")!.execute({ sessionID: "ses_smoke", prompt: { text: "plugin-smoke" }, delivery: "steer" });
const whyText = synthetic.at(-1) ?? "";
check(
  "/why narrates the fact and its receipt",
  whyText.includes("ex:plugin-smoke") && whyText.includes("msg_smoke_1"),
  whyText.split("\n")[0]
);

await commands.get("memory")!.execute({ sessionID: "ses_smoke", prompt: { text: "" }, delivery: "steer" });
const memoryText = synthetic.at(-1) ?? "";
check(
  "/memory lists live knowledge with receipts",
  memoryText.includes("--- live ---") &&
    memoryText.includes("ex:plugin-smoke") &&
    memoryText.includes("oc:entry:msg_smoke_1"),
  memoryText.split("\n")[0]
);

// ---- validity windows: external writes and time transitions refresh cache --
// An external ledger write (not through persist()) changes the fingerprint,
// and a validity-window boundary must invalidate the cached block even when
// the ledger itself is unchanged.
const boundaryMs = Date.now() + 5000;
const boundaryIso = new Date(boundaryMs).toISOString();
const windowKb = MemStore.load(path.join(dir, "memory.nq"));
windowKb.assert({
  session: "ses_smoke",
  entryId: "msg_window_1",
  s: "ex:plugin-expiring",
  p: "a",
  o: "mem:Task",
  model: "smoke",
  validUntil: boundaryIso,
});
windowKb.assert({
  session: "ses_smoke",
  entryId: "msg_window_2",
  s: "ex:plugin-upcoming",
  p: "a",
  o: "mem:Task",
  model: "smoke",
  validFrom: boundaryIso,
  validUntil: new Date(boundaryMs + 60_000).toISOString(),
});
await windowKb.save(dir);
const windowSystem1: any[] = [];
await hooks.get("context")!({ sessionID: "ses_smoke", agent: "build", system: windowSystem1, messages: [], tools: {}, options: {} });
const windowText1 = String(windowSystem1[0]?.text ?? "");
check(
  "external ledger write refreshes the rehydration cache",
  windowText1.includes("ex:plugin-expiring") && !windowText1.includes("ex:plugin-upcoming"),
  windowText1.split("\n").slice(1, 3).join(" | ")
);
await new Promise((resolve) => setTimeout(resolve, 5200));
const windowSystem2: any[] = [];
await hooks.get("context")!({ sessionID: "ses_smoke", agent: "build", system: windowSystem2, messages: [], tools: {}, options: {} });
const windowText2 = String(windowSystem2[0]?.text ?? "");
check(
  "validity-window transition expires the cache without a ledger write",
  !windowText2.includes("ex:plugin-expiring") && windowText2.includes("ex:plugin-upcoming"),
  windowText2.split("\n").slice(1, 4).join(" | ")
);

// ---- missing ledger: inject nothing, never throw, recover when created -----
const emptyDir = mkdtempSync(path.join(os.tmpdir(), "contextual-empty-"));
let emptyHook: ((event: any) => Promise<void> | void) | undefined;
const emptyCtx: any = {
  ...ctx,
  options: { memoryDir: emptyDir },
  location: { directory: emptyDir },
  session: {
    ...ctx.session,
    hook: async (name: string, callback: (event: any) => Promise<void> | void) => {
      if (name === "context") emptyHook = callback;
      return registration;
    },
  },
};
const emptyCleanup = await (plugin as any).setup(emptyCtx);
let emptyThrew = "";
const emptySystem1: any[] = [];
try {
  await emptyHook!({ sessionID: "ses_empty", agent: "build", system: emptySystem1, messages: [], tools: {}, options: {} });
} catch (e) {
  emptyThrew = String(e).slice(0, 200);
}
check(
  "missing ledger injects nothing and does not throw",
  emptyThrew === "" && emptySystem1.length === 0,
  `${emptyThrew} / ${emptySystem1.length} entries`
);
const lateDirKb = new MemStore();
lateDirKb.assert({ session: "ses_empty", entryId: "msg_empty_1", s: "ex:appears-later", p: "a", o: "mem:Task", model: "smoke" });
await lateDirKb.save(emptyDir);
const emptySystem2: any[] = [];
await emptyHook!({ sessionID: "ses_empty", agent: "build", system: emptySystem2, messages: [], tools: {}, options: {} });
check(
  "context recovers when the ledger appears later",
  emptySystem2.length === 1 && String(emptySystem2[0]?.text ?? "").includes("ex:appears-later"),
  String(emptySystem2[0]?.text ?? "").split("\n")[1]
);
void 0;
await emptyCleanup();

// ---- a broken engine must not take the session down ------------------------
// Reads run in a Node subprocess. When that subprocess fails (bad node binary,
// broken dependency tree, unreadable KB) the hooks must degrade to "no memory",
// never abort the session that hosts them.
const degradedCtx: any = { ...ctx, options: { memoryDir: dir, nodeBinary: "/nonexistent/node" } };
const degradedCleanup = await (plugin as any).setup(degradedCtx);
let hookThrew = "";
const degradedSystem: any[] = [];
const degradedEvent: any = { sessionID: "ses_degraded", agent: "build", system: degradedSystem, messages: [], tools: {}, options: {} };
try {
  await hooks.get("context")!(degradedEvent);
  await hooks.get("compaction")!({ ...degradedEvent, system: [] });
} catch (e) {
  hookThrew = String(e).slice(0, 200);
}
await degradedCleanup();
check("hooks degrade instead of throwing when the engine is broken", hookThrew === "", hookThrew);
check("degraded context hook injects nothing", degradedSystem.length === 0, `${degradedSystem.length} entries`);

// ---- regression: memory follows the session's project, not the server cwd --
// A shared OpenCode server runs with the directory it was launched from (often
// the home dir), while each session belongs to a project. The ledger must land
// in the session's project.
const serverDir = mkdtempSync(path.join(os.tmpdir(), "contextual-server-"));
const projectDir = mkdtempSync(path.join(os.tmpdir(), "contextual-project-"));
const sessionTools: any[] = [];
const sessionCtx: any = {
  options: { memoryDir: ".opencode/memory" },
  location: { directory: serverDir },
  tool: {
    transform: async (cb: (editor: any) => void) => {
      cb({
        list: () => sessionTools,
        get: (id: string) => sessionTools.find((t) => t.name === id),
        namespace: () => {},
        add: (tool: any) => sessionTools.push(tool),
        update: () => {},
        remove: () => {},
      });
      return registration;
    },
  },
  command: { transform: async () => registration },
  session: {
    hook: async () => registration,
    get: async () => ({ location: { directory: projectDir } }),
  },
  event: { subscribe: async function* () {} },
};
const sessionCleanup = await (plugin as any).setup(sessionCtx);
await sessionTools
  .find((t) => t.name === "assert")
  .execute(
    { s: "ex:session-scoped", p: "a", o: "mem:Decision" },
    { messageID: "msg_smoke_3", sessionID: "ses_smoke_3", agent: "build", id: "call_3" }
  );
await sessionCleanup();
const inProject = existsSync(path.join(projectDir, ".opencode", "memory", "memory.nq"));
const inServer = existsSync(path.join(serverDir, ".opencode", "memory", "memory.nq"));
check(
  "memory lands in the session's project, not the server directory",
  inProject && !inServer,
  `project:${inProject} server:${inServer}`
);

// ---- Memoria authority: read-only, cached, never written to the ledger ----
{
  const memoriaProject = mkdtempSync(path.join(os.tmpdir(), "contextual-memoria-"));
  const callsFile = path.join(memoriaProject, "memoria-calls.txt");
  const fakeBin = path.join(memoriaProject, "fake-memoria.mjs");
  const payload = {
    scope: "project:contextual-memoria",
    asOf: "2026-12-29T00:00:00.000Z",
    records: [
      {
        id: "rec-oc-1",
        key: "project.rule",
        kind: "constraint",
        title: "Rule",
        statement: "Owner rule for the project",
        scope: ["project:contextual-memoria", "global"],
        status: "active",
        authority: "owner",
        confidence: 1,
        tags: [],
        validFrom: null,
        validTo: null,
        staleAfter: null,
        provenance: "ses_owner",
        sourceUrl: null,
        recordedAt: null,
        approvedAt: null,
      },
    ],
  };
  writeFileSync(
    fakeBin,
    `#!/usr/bin/env node\nimport { appendFileSync } from "node:fs";\nappendFileSync(${JSON.stringify(callsFile)}, "call\\n");\nprocess.stdout.write(JSON.stringify({...${JSON.stringify(payload)}, scope:process.argv[4]}));\n`,
    "utf8"
  );
  chmodSync(fakeBin, 0o755);
  const saved = { on: process.env.CONTEXTUAL_MEMORIA, bin: process.env.CONTEXTUAL_MEMORIA_BIN };
  process.env.CONTEXTUAL_MEMORIA = "on";
  delete process.env.CONTEXTUAL_MEMORIA_SCOPE;
  process.env.CONTEXTUAL_MEMORIA_BIN = fakeBin;
  const memoriaHooks = new Map<string, (event: any) => Promise<void> | void>();
  const memoriaCtx: any = {
    ...sessionCtx,
    options: { memoryDir: path.join(memoriaProject, ".opencode/memory"), allowOutsideMemoryDir: true },
    location: { directory: memoriaProject },
    session: {
      hook: async (name: string, cb: (event: any) => Promise<void> | void) => {
        memoriaHooks.set(name, cb);
        return registration;
      },
      get: async ({ sessionID }: any) => ({ location: { directory: sessionID === "other" ? projectDir : memoriaProject } }),
    },
  };
  const memoriaCleanup = await (plugin as any).setup(memoriaCtx);
  const mSystem1: any[] = [];
  await memoriaHooks.get("context")!({ sessionID: "ses_memoria", agent: "build", system: mSystem1, messages: [], tools: {}, options: {} });
  const mText1 = String(mSystem1[0]?.text ?? "");
  const mSystem2: any[] = [];
  await memoriaHooks.get("context")!({ sessionID: "ses_memoria", agent: "build", system: mSystem2, messages: [], tools: {}, options: {} });
  const calls = readFileSync(callsFile, "utf8").trim().split("\n").filter(Boolean).length;
  const other: any[] = [];
  await memoriaHooks.get("context")!({ sessionID: "other", system: other });
  check("shared ledger keeps distinct Memoria scopes", other[0]?.text.includes(`scope="project:${path.basename(projectDir).toLowerCase()}"`) === true);
  await memoriaCleanup();
  process.env.CONTEXTUAL_MEMORIA = saved.on ?? "off";
  if (saved.bin === undefined) delete process.env.CONTEXTUAL_MEMORIA_BIN;
  else process.env.CONTEXTUAL_MEMORIA_BIN = saved.bin;
  check(
    "context hook injects read-only Memoria authority",
    mSystem1.length === 1 &&
      mText1.includes("<memory-memoria") &&
      mText1.includes("id: rec-oc-1") &&
      mText1.includes("authority: owner") &&
      mText1.includes("provenance: ses_owner"),
    mText1.slice(0, 120)
  );
  check("Memoria authority is cached across model calls", mSystem2.length === 1 && calls === 1, `${calls} CLI call(s)`);
  check(
    "Memoria injection never creates or writes the local ledger",
    !existsSync(path.join(memoriaProject, ".opencode", "memory", "memory.nq"))
  );
}

// ---- cleanup persists -----------------------------------------------------
await cleanup();
let loadedQuads = 0;
let loadedOk = false;
try {
  const loaded = MemStore.load(path.join(dir, "memory.nq"));
  loadedQuads = loaded.store.size;
  loadedOk = loadedQuads > 0;
} catch (e) {
  console.error(`  memory.nq did not load: ${String(e)}`);
}
check("cleanup persisted a KB that MemStore.load reads back", loadedOk, `${loadedQuads} quads`);

console.log(failures === 0 ? "\nPLUGIN SMOKE (OpenCode) PASSED" : `\nPLUGIN SMOKE (OpenCode) FAILED (${failures})`);
process.exit(failures === 0 ? 0 : 1);
