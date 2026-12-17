/**
 * Harness acceptance: the generic mounting layer, machine-checked.
 *
 * H1 Claude session → replay keeps the tool-use id as the receipt.
 * H2 Codex session → replay keeps the call id as the receipt.
 * H3 SessionStart hook rehydrates live knowledge as additionalContext.
 * H4 PreToolUse hook spools the receipt the Codex MCP path consumes.
 * H5 MCP initialize / tools/list / assert / why / query guard.
 * H6 Plugin bundle: both manifests, shared hooks + MCP + skill, valid JSON.
 */
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, existsSync, renameSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { parseClaudeSession } from "../src/harness/claude.js";
import { parseCodexSession } from "../src/harness/codex.js";
import { runHook } from "../src/hook.js";
import { defaultContext, handleRequest, receiptFor } from "../src/mcp.js";
import { writePluginBundle } from "../src/plugin.js";
import { canonical } from "../src/queries.js";
import { takeReceipt } from "../src/receipts.js";
import { replay } from "../src/pi-session.js";
import { MemStore } from "../src/store.js";
import { HARNESS } from "../src/vocab.js";

let failures = 0;
const check = (name: string, ok: boolean, note = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${note ? " — " + note : ""}`);
  if (!ok) failures++;
};
const temp = (tag: string) => mkdtempSync(path.join(tmpdir(), `ctx-${tag}-`));

// H1: Claude transcript. The memory call's tool_use id is the receipt.
const claudeTranscript = [
  { type: "user", uuid: "u1", sessionId: "s1", timestamp: "2026-01-01T00:00:00Z", message: { role: "user", content: "We decided to use RDF-star." } },
  {
    type: "assistant",
    uuid: "a1",
    parentUuid: "u1",
    sessionId: "s1",
    timestamp: "2026-01-01T00:00:01Z",
    message: {
      role: "assistant",
      content: [
        { type: "text", text: "Recording that." },
        { type: "tool_use", id: "toolu_1", name: "mcp__plugin_contextual_contextual__memory_assert", input: { s: "ex:use-rdf-star", p: "a", o: "mem:Decision" } },
      ],
    },
  },
]
  .map((l) => JSON.stringify(l))
  .join("\n");
{
  const session = parseClaudeSession(claudeTranscript);
  const { kb, calls } = replay(new MemStore(), session);
  const live = await canonical(kb);
  check(
    "H1 claude session → tool-use receipt",
    calls.length === 1 && calls[0].entryId === "toolu_1" && live.some((f) => f.s === "ex:use-rdf-star" && f.entryIds.includes("toolu_1")),
    `${calls.length} call(s), ${live.length} live fact(s)`
  );
  check("H1 claude entry ids resolve", live.every((f) => f.entryIds.every((id) => session.entryIds.has(id))));
}

// H2: Codex rollout. The function call id is the receipt.
const codexRollout = [
  { type: "session_meta", payload: { id: "s2", cwd: "/tmp" } },
  { type: "response_item", payload: { type: "message", id: "m1", role: "user", content: [{ type: "input_text", text: "Track this." }] } },
  {
    type: "response_item",
    payload: { type: "function_call", id: "fc_1", call_id: "call_1", name: "mcp__contextual__memory_assert", arguments: JSON.stringify({ s: "ex:codex-fact", p: "a", o: "mem:Task" }) },
  },
]
  .map((l) => JSON.stringify(l))
  .join("\n");
{
  const session = parseCodexSession(codexRollout);
  const { kb, calls } = replay(new MemStore(), session);
  const live = await canonical(kb);
  check(
    "H2 codex rollout → call-id receipt",
    calls.length === 1 && calls[0].entryId === "call_1" && live.some((f) => f.s === "ex:codex-fact" && f.entryIds.includes("call_1")),
    `${calls.length} call(s), ${live.length} live fact(s)`
  );
}

// A project with one recorded fact, written through the store.
const project = temp("project");
const memoryDir = path.join(project, ".pi", "memory");
{
  const kb = new MemStore();
  kb.assert({ session: "s1", entryId: "entry_1", s: "ex:hook-fact", p: "a", o: "mem:Constraint" });
  await kb.save(memoryDir);
}

// H3: SessionStart hook.
{
  const res = await runHook({ hook_event_name: "SessionStart", cwd: project, source: "startup" }, { dir: memoryDir });
  const parsed = JSON.parse(res.stdout);
  check(
    "H3 SessionStart rehydrates",
    res.exitCode === 0 && parsed.hookSpecificOutput?.hookEventName === "SessionStart" && String(parsed.hookSpecificOutput.additionalContext).includes("ex:hook-fact"),
    res.stdout.slice(0, 80)
  );
}

// H4: PreToolUse spools a receipt for the MCP server.
{
  const dir = path.join(project, ".pi", "memory");
  const res = await runHook(
    { hook_event_name: "PreToolUse", cwd: project, session_id: "s9", tool_name: "mcp__contextual__memory_assert", tool_use_id: "call_42" },
    { dir }
  );
  const pending = takeReceipt(dir, "assert", "s9");
  check("H4 PreToolUse spools receipt", res.stdout === "" && pending?.receipt === "call_42", JSON.stringify(pending));
  check("H4 spool is consumed once", takeReceipt(dir, "assert", "s9") === null);
}

// H5: MCP request handling.
{
  const dir = path.join(temp("mcp"), ".pi", "memory");
  const ctx = { dir, receipt: (tool: string, meta: Record<string, unknown>) => receiptFor(dir, tool, meta) };
  const init = (await handleRequest({ id: 1, method: "initialize", params: { protocolVersion: "2025-06-18" } }, ctx)) as any;
  const list = (await handleRequest({ id: 2, method: "tools/list" }, ctx)) as any;
  const write = (await handleRequest(
    {
      id: 3,
      method: "tools/call",
      params: { name: "memory_assert", arguments: { s: "ex:mcp-fact", p: "a", o: "mem:Decision" }, _meta: { "claudecode/toolUseId": "toolu_9" } },
    },
    ctx
  )) as any;
  const why = (await handleRequest({ id: 4, method: "tools/call", params: { name: "memory_why", arguments: { subject: "ex:mcp-fact" } } }, ctx)) as any;
  const whyIri = (await handleRequest(
    { id: 6, method: "tools/call", params: { name: "memory_why", arguments: { subject: "https://contextual.project/ns/ex#mcp-fact" } } },
    ctx
  )) as any;
  const commented = (await handleRequest(
    { id: 7, method: "tools/call", params: { name: "memory_query", arguments: { sparql: "SELECT ?s WHERE { ?s ?p ?o } # SERVICE LOAD FROM" } } },
    ctx
  )) as any;
  const fromVar = (await handleRequest(
    { id: 8, method: "tools/call", params: { name: "memory_query", arguments: { sparql: 'SELECT ?from WHERE { ?from ?p "DELETE" }' } } },
    ctx
  )) as any;
  const describe = (await handleRequest(
    { id: 9, method: "tools/call", params: { name: "memory_query", arguments: { sparql: "DESCRIBE <https://example.com/x>" } } },
    ctx
  )) as any;
  const guard = (await handleRequest(
    { id: 5, method: "tools/call", params: { name: "memory_query", arguments: { sparql: "SELECT * WHERE { SERVICE <http://x> { ?s ?p ?o } }" } } },
    ctx
  )) as any;
  check("H5 initialize", init?.result?.serverInfo?.name === "contextual");
  check("H5 tools/list", Array.isArray(list?.result?.tools) && list.result.tools.length === 4, `${list?.result?.tools?.length} tools`);
  check("H5 assert uses _meta receipt", String(write?.result?.content?.[0]?.text).includes("toolu_9"));
  check("H5 why resolves the receipt", String(why?.result?.content?.[0]?.text).includes("toolu_9"));
  check("H5 why accepts a full IRI", JSON.parse(String(whyIri?.result?.content?.[0]?.text)).status === "canonical");
  check("H5 query guard rejects SERVICE", guard?.result?.isError === true);
  check("H5 guard ignores comments", commented?.result?.isError !== true);
  check("H5 guard ignores ?from and quoted keywords", fromVar?.result?.isError !== true);
  check("H5 guard rejects non-SELECT forms", describe?.result?.isError === true);

  // Notifications are never answered (JSON-RPC), and the project directory
  // comes from CONTEXTUAL_PROJECT_DIR when the harness sets it.
  const note = await handleRequest({ method: "notifications/roots/list_changed" }, ctx);
  check("H5 notifications are never answered", note === null);
  const prev = process.env.CONTEXTUAL_PROJECT_DIR;
  process.env.CONTEXTUAL_PROJECT_DIR = project;
  try {
    check("H5 defaultContext uses the project dir", defaultContext().dir === path.join(project, HARNESS.memoryDir), defaultContext().dir);
  } finally {
    if (prev === undefined) delete process.env.CONTEXTUAL_PROJECT_DIR;
    else process.env.CONTEXTUAL_PROJECT_DIR = prev;
  }

  // Without a harness-supplied tool id or a spooled receipt, the fallback
  // must still be unique per write.
  const f1 = receiptFor(dir, "assert", {});
  const f2 = receiptFor(dir, "assert", {});
  check("H5 fallback receipts are unique", f1.receipt !== f2.receipt, `${f1.receipt} / ${f2.receipt}`);
}

// H6: the generated bundle is self-contained and relocatable.
{
  const root = temp("bundle");
  const contextualRoot = process.cwd();
  const bundle = writePluginBundle({ root, contextualRoot, version: "9.9.9" });
  // Move the plugin away from where it was generated before testing it: an
  // installed plugin lives in the harness cache, not next to this checkout.
  const plugin = path.join(temp("relocated"), "contextual");
  mkdirSync(path.dirname(plugin), { recursive: true });
  renameSync(bundle.pluginDir, plugin);
  const claudeManifest = JSON.parse(readFileSync(path.join(plugin, ".claude-plugin", "plugin.json"), "utf8"));
  const codexManifest = JSON.parse(readFileSync(path.join(plugin, ".codex-plugin", "plugin.json"), "utf8"));
  const claudeMarket = JSON.parse(readFileSync(path.join(root, ".claude-plugin", "marketplace.json"), "utf8"));
  const codexMarket = JSON.parse(readFileSync(path.join(root, ".agents", "plugins", "marketplace.json"), "utf8"));
  const hooks = JSON.parse(readFileSync(path.join(plugin, "hooks", "hooks.json"), "utf8"));
  const mcp = JSON.parse(readFileSync(path.join(plugin, ".mcp.json"), "utf8"));
  const codexMcp = JSON.parse(readFileSync(path.join(plugin, ".mcp.codex.json"), "utf8"));
  check("H6 both manifests", claudeManifest.name === "contextual" && codexManifest.name === "contextual" && codexManifest.version === "9.9.9");
  check(
    "H6 marketplaces point at the plugin",
    claudeMarket.plugins?.[0]?.source === "./plugins/contextual" &&
      codexMarket.plugins?.[0]?.source?.source === "local" &&
      codexMarket.plugins?.[0]?.source?.path === "./plugins/contextual"
  );
  check("H6 hooks cover start/prompt/write", !!(hooks.hooks.SessionStart && hooks.hooks.UserPromptSubmit && hooks.hooks.PreToolUse));
  check(
    "H6 mcp servers launch the bundled engine",
    mcp.mcpServers?.contextual?.args?.[0] === "${CLAUDE_PLUGIN_ROOT}/dist/mcp.js" &&
      codexMcp.mcpServers?.contextual?.cwd === "." &&
      codexMcp.mcpServers?.contextual?.args?.[0] === "dist/mcp.js" &&
      codexMcp.mcpServers?.contextual?.env?.CONTEXTUAL_PLUGIN_CWD === "1"
  );
  check(
    "H6 engine is mounted in the plugin",
    existsSync(path.join(plugin, "dist", "mcp.js")) &&
      existsSync(path.join(plugin, "dist", "hook.js")) &&
      existsSync(path.join(plugin, "node_modules", "@comunica", "query-sparql")) &&
      JSON.parse(readFileSync(path.join(plugin, "package.json"), "utf8")).type === "module"
  );
  const generatedText = ["hooks/entry.js", ".mcp.json", ".mcp.codex.json", "hooks/hooks.json", "hooks/hooks.codex.json"]
    .map((f) => readFileSync(path.join(plugin, f), "utf8"))
    .join("\n");
  check("H6 no checkout path in the bundle", !generatedText.includes(contextualRoot) && !generatedText.includes(plugin));
  check(
    "H6 manifest references exist",
    existsSync(path.join(plugin, codexManifest.hooks)) && existsSync(path.join(plugin, codexManifest.mcpServers)) && existsSync(path.join(plugin, "skills", "contextual-memory", "SKILL.md"))
  );
  check("H6 entry selects the harness", readFileSync(path.join(plugin, "hooks", "entry.js"), "utf8").includes("CONTEXTUAL_HARNESS"));

  // The entry must actually run the handler, not merely import it: the
  // module's auto-run guard only fires when hook.js is argv[1]. Seed each
  // harness's ledger through its own MCP server (the namespaces differ), then
  // check the entry selects that harness from argv and rehydrates it.
  for (const id of ["pi", "claude", "codex"]) {
    const hookProject = temp(`hook-${id}`);
    const env = { ...process.env, CONTEXTUAL_HARNESS: id };
    execFileSync(process.execPath, [path.join(process.cwd(), "dist", "mcp.js")], {
      cwd: hookProject,
      env,
      input:
        JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          method: "tools/call",
          params: { name: "memory_assert", arguments: { s: "ex:entry-fact", p: "a", o: "mem:Decision" } },
        }) + "\n",
      encoding: "utf8",
    });
    const out = execFileSync(process.execPath, [path.join(plugin, "hooks", "entry.js"), id], {
      input: JSON.stringify({ hook_event_name: "SessionStart", cwd: hookProject, source: "startup" }),
      encoding: "utf8",
      env: { ...env, CONTEXTUAL_HARNESS: "" },
    });
    check(`H6 entry runs the hook end to end (${id})`, out.includes("ex:entry-fact"), out.slice(0, 80));
  }

  // Codex launches a plugin's MCP server with cwd = the plugin root (the
  // shipped convention: `cwd: "."` in every official plugin that runs a local
  // server). The project is then only knowable from what the hook recorded,
  // keyed by the session id Codex sends in `_meta`.
  {
    const project = temp("plugin-cwd");
    const env = { ...process.env, CONTEXTUAL_HARNESS: "codex", CLAUDE_PLUGIN_ROOT: plugin };
    execFileSync(process.execPath, [path.join(plugin, "hooks", "entry.js"), "codex"], {
      cwd: project,
      env,
      input: JSON.stringify({
        hook_event_name: "PreToolUse",
        cwd: project,
        session_id: "s-plugin",
        tool_name: "mcp__contextual__memory_assert",
        tool_use_id: "call_plugin",
      }),
      encoding: "utf8",
    });
    const state = JSON.parse(readFileSync(path.join(plugin, ".contextual-sessions.json"), "utf8"));
    check("H6 hook records the project in the plugin", state["s-plugin"]?.project === project, String(state["s-plugin"]?.project));
    const out = execFileSync(process.execPath, [path.join(plugin, "dist", "mcp.js")], {
      cwd: plugin,
      env: { ...env, CONTEXTUAL_PLUGIN_CWD: "1" },
      input:
        JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          method: "tools/call",
          params: {
            name: "memory_assert",
            arguments: { s: "ex:plugin-fact", p: "a", o: "mem:Task" },
            _meta: { sessionId: "s-plugin" },
          },
        }) + "\n",
      encoding: "utf8",
    });
    check(
      "H6 plugin-cwd MCP resolves the project",
      out.includes("codex:entry:call_plugin") && existsSync(path.join(project, ".codex", "memory", "memory.nq")),
      out.slice(0, 140)
    );
  }
}

// H7: the Codex receipt bridge, end to end across processes.
// Codex sends no tool id to MCP, so PreToolUse spools it and the server eats it.
{
  const proj = temp("bridge");
  const env = { ...process.env, CONTEXTUAL_HARNESS: "codex" };
  execFileSync(process.execPath, [path.join(process.cwd(), "dist", "hook.js")], {
    cwd: proj,
    env,
    input: JSON.stringify({
      hook_event_name: "PreToolUse",
      cwd: proj,
      session_id: "s-bridge",
      tool_name: "mcp__contextual__memory_assert",
      tool_use_id: "call_bridge",
    }),
    encoding: "utf8",
  });
  const out = execFileSync(process.execPath, [path.join(process.cwd(), "dist", "mcp.js")], {
    cwd: proj,
    env,
    input:
      JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: { name: "memory_assert", arguments: { s: "ex:bridge-fact", p: "a", o: "mem:Task" } },
      }) + "\n",
    encoding: "utf8",
  });
  check("H7 codex spool → MCP receipt", out.includes("codex:entry:call_bridge"), out.slice(0, 140));
}

// H8: a request split across stdin chunks is still framed correctly.
{
  const framed = await new Promise<string>((resolve, reject) => {
    const child = spawn(process.execPath, [path.join(process.cwd(), "dist", "mcp.js")], {
      cwd: temp("framing"),
      env: { ...process.env, CONTEXTUAL_HARNESS: "pi" },
    });
    let out = "";
    child.stdout.on("data", (d) => (out += String(d)));
    child.on("error", reject);
    child.on("close", () => resolve(out));
    const line = JSON.stringify({ jsonrpc: "2.0", id: 7, method: "tools/list" }) + "\n";
    child.stdin.write(line.slice(0, 8));
    setTimeout(() => {
      child.stdin.write(line.slice(8));
      child.stdin.end();
    }, 50);
  });
  check("H8 split-line framing", framed.includes('"id":7') && framed.includes("memory_assert"), framed.slice(0, 80));
}

// H9: concurrent MCP writers must not lose quads (cross-process file lock).
{
  const proj = temp("concurrent");
  const env = { ...process.env, CONTEXTUAL_HARNESS: "codex" };
  const mcpPath = path.join(process.cwd(), "dist", "mcp.js");
  const writes = Array.from(
    { length: 6 },
    (_, i) =>
      new Promise<void>((resolve, reject) => {
        const child = spawn(process.execPath, [mcpPath], { cwd: proj, env });
        child.on("error", reject);
        child.on("close", (code) => (code === 0 ? resolve() : reject(new Error(`mcp exit ${code}`))));
        child.stdin.end(
          JSON.stringify({
            jsonrpc: "2.0",
            id: 1,
            method: "tools/call",
            params: { name: "memory_assert", arguments: { s: `ex:parallel-${i}`, p: "a", o: "mem:Task" } },
          }) + "\n"
        );
      })
  );
  await Promise.all(writes);
  const ledger = readFileSync(path.join(proj, ".codex", "memory", "memory.nq"), "utf8");
  const survived = new Set([...ledger.matchAll(/ex#parallel-[0-9]+/g)].map((m) => m[0]));
  check("H9 concurrent MCP writes all survive", survived.size === 6, `${survived.size}/6`);
}

console.log(failures ? `\n${failures} failure(s)` : "\nall harness checks passed");
assert.equal(failures, 0);
