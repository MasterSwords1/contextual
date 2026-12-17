/**
 * Harness adapters: everything contextual needs from a coding-agent harness.
 *
 * The memory engine is harness-neutral. A harness contributes:
 *   - identity: the prefix and namespace its receipts, session graphs and
 *     maintenance graphs live under ("pi" / "oc" today)
 *   - a project-relative memory directory
 *   - a session adapter that reads an exported session into the neutral shape
 *   - capabilities: which mounting surfaces (tools, commands, hooks) it offers
 *
 * Adding a harness means adding one file under src/harness/ and registering it
 * in index.ts. The engine never imports a harness SDK.
 */
export interface HarnessMessage {
    role: string;
    content: unknown;
}
/** One entry in a session transcript (message, compaction, custom). */
export interface SessionEntry {
    type: string;
    id: string;
    parentId?: string | null;
    timestamp?: string;
    message?: HarnessMessage;
    summary?: string;
    firstKeptEntryId?: string;
    [k: string]: unknown;
}
/** A memory tool call, keyed to the message that made it (the receipt). */
export interface ToolCall {
    tool: "memory.assert" | "memory.supersede";
    args: Record<string, unknown>;
    entryId: string;
}
/** Neutral session shape shared by every harness adapter. */
export interface Session {
    header: Record<string, unknown>;
    entries: SessionEntry[];
    /** Message text, flattened, per entry id (for compaction seed matching). */
    textById: Map<string, string>;
    entryIds: Set<string>;
}
/** Reads a harness's exported session format into the neutral shape. */
export interface SessionAdapter {
    /** File extension the CLI recognises, e.g. ".jsonl" or ".json". */
    extension: string;
    /** Human description of the accepted export format. */
    format: string;
    parse(text: string): Session;
}
/** Which mounting surfaces a harness offers. */
export interface Capabilities {
    /** Agent-callable memory tools. */
    tools: boolean;
    /** Slash commands / command palette entries. */
    commands: boolean;
    /** A pre-model-call hook that can inject memory context. */
    contextHook: boolean;
    /** A compaction hook that can replace the summary. */
    compactionHook: boolean;
    /** An idle event suitable for background extraction. */
    idleExtraction: boolean;
}
export interface HarnessDefinition {
    /** Stable id used by CONTEXTUAL_HARNESS, e.g. "pi". */
    id: string;
    /** Human name. */
    label: string;
    /** Prefix label for the harness namespace in Turtle/SPARQL ("pi", "oc"). */
    prefix: string;
    /** Namespace IRI for receipts and maintenance graphs. */
    namespace: string;
    /** Literal prefix on receipts, e.g. "pi:entry:". */
    receiptPrefix: string;
    /** Project-relative memory directory, e.g. ".pi/memory". */
    memoryDir: string;
    capabilities: Capabilities;
    session: SessionAdapter;
}
