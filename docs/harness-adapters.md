# Harness adapters

contextual's memory engine is harness-neutral. A *harness* is the coding agent
contextual runs inside (pi, OpenCode, ...). This branch turns the pi-specific
edges into a small adapter layer so another harness can be added by writing one
file under `src/harness/` and registering it in `src/harness/index.ts`.

**Status on this branch:** pi is fully supported (behavior unchanged, original
acceptance suite green). OpenCode is implemented: the session adapter, the V2
plugin mounting layer (`src/harness/opencode-plugin.ts`), the loadable entry
(`opencode-plugin/`) and its own acceptance/smoke suites. No pi file is touched
by the OpenCode work.

## The contract

`src/harness/types.ts`:

```ts
interface HarnessDefinition {
  id: string;              // "pi" | "opencode" — selected by CONTEXTUAL_HARNESS
  label: string;
  prefix: string;          // Turtle/SPARQL prefix label: "pi" | "oc"
  namespace: string;       // receipt + graph namespace IRI
  receiptPrefix: string;   // "pi:entry:" | "oc:entry:"
  memoryDir: string;       // project-relative workspace: ".pi/memory" | ".opencode/memory"
  capabilities: {
    tools: boolean;
    commands: boolean;
    contextHook: boolean;    // pre-model-call memory injection
    compactionHook: boolean; // replace the compaction summary
    idleExtraction: boolean; // background extraction trigger
  };
  session: {
    extension: string;     // ".jsonl" | ".json"
    format: string;        // human description of the export format
    parse(text: string): Session; // -> { header, entries, textById, entryIds }
  };
}
```

`Session` is the neutral transcript shape (`header`, `entries`, `textById`,
`entryIds`); `replay()` and `keptTail()` in `src/pi-session.ts` operate on it, so
they work for any harness that can produce it.

## Selection

`CONTEXTUAL_HARNESS` picks the adapter; the default is `pi`, so existing
deployments are untouched:

```sh
CONTEXTUAL_HARNESS=pi       ctx knowledge        # .pi/memory, pi:entry receipts
CONTEXTUAL_HARNESS=opencode ctx knowledge        # .opencode/memory, oc:entry receipts
```

The selection feeds `src/vocab.ts` (`HARNESS`, `HARNESS_NS`, `PREFIXES`,
session/changelog/meta graph IRIs), and every module that used to hardcode `pi:`
now reads the active adapter: store (annotations and receipts), queries
(session join, receipt stripping), extraction (quarantine graph, provenance,
known prefixes), validation, compaction rendering, and the CLI (workspace,
session file extension and parser).

## Current adapter inventory

| harness | identity | workspace | session adapter | mounting |
| --- | --- | --- | --- | --- |
| pi | `pi:` / `.../ns/pi#` | `.pi/memory` | implemented (`pi-session.ts`) | `.pi/extensions/contextual.ts` |
| OpenCode | `oc:` / `.../ns/oc#` | `.opencode/memory` | implemented (`harness/opencode.ts`) | V2 plugin: `harness/opencode-plugin.ts`, entry `opencode-plugin/` |

## OpenCode: how it is mounted

`opencode-plugin/index.ts` selects `CONTEXTUAL_HARNESS=opencode` before the
engine loads, then re-exports the V2 plugin from `dist/` (run `npm run build`
first). Point OpenCode at the directory:

```jsonc
{ "plugins": ["/absolute/path/to/contextual/opencode-plugin"] }
```

Plugin options: `memoryDir`, `extract: "on"` and `extractModel: "provider/model"`.

The plugin registers:

- tools via `ctx.tool.transform` (`memory.assert`, `memory.supersede`, `memory.query`),
- commands via `ctx.command.transform` (`/why`, `/memory`, `/studio`),
- rehydration via `ctx.session.hook("context")`,
- grounded compaction via `ctx.session.hook("compaction")` + `event.result`,
- idle extraction via `ctx.event.subscribe({ types: ["session.idle"] })`.

Tests: `scripts/acceptance-opencode.ts` and `scripts/plugin-smoke-opencode.ts`,
both run with `CONTEXTUAL_HARNESS=opencode`.

## OpenCode: known limits

- Concurrency: the ledger is loaded once per plugin instance and saved after
  each write. Saves merge quads another writer appended since load, but a true
  concurrent write from another process can still race. One server per project
  is the supported setup.
- `/why`, `/memory` and `/studio` output is delivered as synthetic session
  messages; there is no TUI overlay in a server plugin.
- Extraction notifications go to the server log.
- OpenCode compactions are retain-none: `ctx compact` uses the full canonical
  set rather than a kept-tail subset.
- Replaying the same session twice is not a no-op: provenance accumulates a new
  `mem:assertedAt` per replay (append-only by design).

## Vocabulary note

`mem:` is shared across harnesses. The harness namespace is per-adapter
(`pi:` or `oc:`), and receipts are `<prefix>:entry:<id>`. `shapes.ttl` currently
accepts both prefixes for the annotate-everything contract; generating the
pattern from the active harness is a TODO.
