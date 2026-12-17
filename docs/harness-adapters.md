# Harness adapters

contextual's memory engine is harness-neutral. A *harness* is the coding agent
contextual runs inside (pi, OpenCode, ...). This branch turns the pi-specific
edges into a small adapter layer so another harness can be added by writing one
file under `src/harness/` and registering it in `src/harness/index.ts`.

**Status on this branch:** pi is fully supported (behavior unchanged, original
acceptance suite green). OpenCode is *prepared only*: its identity, workspace and
capabilities are declared, its session adapter throws, and no plugin mounting
layer exists. No OpenCode implementation is included.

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
| OpenCode | `oc:` / `.../ns/oc#` | `.opencode/memory` | **stub (throws)** | **not present** |

## OpenCode: what is prepared, what remains

Prepared in `src/harness/opencode.ts`: id, prefix, namespace, receipt prefix,
workspace, capability flags, session format (`SessionMessageInfo[]` as JSON).

Remaining for the implementation branch:

1. **Session adapter** (`session.parse`): read OpenCode's `SessionMessageInfo[]`
   export; map `user` / `assistant` / `compaction` messages to neutral entries;
   extract memory tool calls from assistant `tool` parts
   (`state.input`), using message ids as receipts.
2. **Plugin mounting layer**: an `@opencode/plugin` V2 package that registers
   - tools via `ctx.tool.transform` (`memory.assert`, `memory.supersede`, `memory.query`),
   - commands via `ctx.command.transform` (`/why`, `/memory`, `/studio`),
   - rehydration via `ctx.session.hook("context")`,
   - grounded compaction via `ctx.session.hook("compaction")` + `event.result`,
   - idle extraction via `ctx.event.subscribe({ types: ["session.idle"] })`.
3. **Model call for extraction**: `ctx.experimental.generate.text` with a
   configured model (`extractModel`).
4. **Output surface**: command results delivered with `ctx.session.synthetic`
   (there is no TUI overlay equivalent in a server plugin).
5. **Tests**: an OpenCode-shaped session fixture and a plugin smoke test that
   drives the real plugin through a mocked V2 context.

The earlier standalone port at `../contextual-opencode` contains a working
prototype of items 1-5 that can inform this branch's implementation; it is not
part of this repository.

## Vocabulary note

`mem:` is shared across harnesses. The harness namespace is per-adapter
(`pi:` or `oc:`), and receipts are `<prefix>:entry:<id>`. `shapes.ttl` currently
accepts both prefixes for the annotate-everything contract; generating the
pattern from the active harness is a TODO.
