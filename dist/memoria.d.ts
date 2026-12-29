export interface MemoriaRecord {
    id: string;
    key: string | null;
    kind: string;
    title: string;
    statement: string;
    scope: string[];
    status: string;
    authority: string | null;
    confidence: number | null;
    tags: string[];
    validFrom: string | null;
    validTo: string | null;
    staleAfter: string | null;
    provenance: string | null;
    sourceUrl: string | null;
    recordedAt: string | null;
    approvedAt: string | null;
}
export interface MemoriaContext {
    scope: string;
    asOf: string;
    records: MemoriaRecord[];
}
export interface MemoriaReadOptions {
    projectDir: string;
    scope?: string;
    env?: NodeJS.ProcessEnv;
    timeoutMs?: number;
    bin?: string;
}
export type MemoriaReader = (projectDir: string) => Promise<MemoriaContext | null>;
/**
 * The Memoria scope inherited by a project directory: `project:<slug>`.
 * Memoria scopes inherit parent path segments and `global`, so one scoped
 * read returns both the project and global authority.
 */
export declare function memoriaScopeFor(projectDir: string): string;
export declare function parseMemoriaRecord(raw: unknown): MemoriaRecord | null;
/** Parse `memoria context --json` output. Returns null on malformed input. */
export declare function parseMemoriaContext(raw: string): MemoriaContext | null;
/** Whether the read-only bridge is enabled (default on; `off`/`0`/`false` disables). */
export declare function memoriaEnabled(env?: NodeJS.ProcessEnv): boolean;
/**
 * Read owner-approved Memoria context for a project. Read-only and fail-open:
 * a missing CLI, missing config, timeout or malformed output returns null so a
 * session is never blocked or failed by Memoria being unavailable.
 */
export declare function fetchMemoriaContext(opts: MemoriaReadOptions): Promise<MemoriaContext | null>;
/** Render owner-approved Memoria records as a bounded, read-only context block. */
export declare function renderMemoriaContext(memoria: MemoriaContext, opts?: {
    maxChars?: number;
    maxRecords?: number;
}): string;
/**
 * The agent instructions shipped as the `memoria-memory` skill in every
 * generated plugin bundle. Kept in sync with Memoria's `integrations/AGENTS.md`
 * contract (read tools, candidate writes, scope inheritance, validity, twin).
 */
export declare const MEMORIA_SKILL = "---\nname: memoria-memory\ndescription: Read owner-approved Memoria memory before work and propose durable records as candidates. Use alongside contextual-memory; Memoria is the cross-project authority and Contextual is the local receipted ledger.\n---\n\nMemoria is the owner-approved, Notion-backed memory authority exposed by the `memoria` MCP server (`memory_context`, `memory_search`, `memory_get`, `memory_timeline`, `memory_propose`, `memory_supersede`, `memory_decide`). Contextual is the local per-project RDF ledger (`memory_assert`, `memory_supersede`, `memory_query`, `memory_why`). They are separate layers: never copy Memoria records into Contextual, never let a local Contextual fact override Memoria, and never write a Contextual fact into Memoria except through an explicit `memory_propose` / `memory_supersede` candidate.\n\n## Start of every task\n\n1. Call `memory_context` with scope `global`.\n2. For project work, also call `memory_context` with scope `project:<name>` (lowercase project slug; path scopes like `project:client/api` inherit parent segments and global).\n3. Apply what it returns. Canonical memory overrides your defaults, guesses and stale assumptions.\n\n## Scopes, validity and reads\n\n- Scopes inherit: `project:client/api` sees `project:client/api`, `project:client` and `global`. A more specific scope's record with the same key overrides the inherited one; a pending candidate never hides an active parent.\n- Records may carry event-time validity (`validFrom`/`validTo`, half-open) and a `staleAfter` re-verification date. Reads evaluate validity at now; pass `as_of` to `memory_context`/`memory_search` to ask about a past or future instant. Treat stale records as needing re-verification.\n- Before answering about the user, a project, the stack or a past decision, call `memory_search` with keywords (add `scope` when known). Use `memory_get` for one record's full details and supersession chain, and `memory_timeline` to see how a record changed.\n\n## Writes are proposals until approved\n\n- New durable fact: `memory_propose` with `kind`, a self-contained `statement` in the user's language, `scope`, `provenance` and calibrated `confidence` (and optional `valid_from`/`valid_to`/`stale_after`).\n- Correcting an active record: `memory_supersede` with its key or id; reuse its key; never create a second active record for the same key.\n- A proposal is a `candidate`, not canonical. Report it as \"recorded as a candidate for owner approval\"; only owner-approved records are established fact.\n- Record durable knowledge only: never credentials, tokens, passwords or one-off chatter. Contextual project facts are not Memoria records; keep the layers separate.\n\n## Decisions and twin\n\n- When a decision is needed and the owner is unavailable, call `memory_decide` with a clear question, 2\u20138 concrete options, `scope` and optional `context`.\n- If it returns `decided`, follow that answer (it is saved as an active owner decision).\n- If it returns `parked`, do not treat it as an answer or guess: continue with independent work and tell the owner to answer it in the localhost twin dashboard (`memoria twin`).\n- If it returns `disabled`, nothing was written; do not treat it as a decision or guess \u2014 let the owner handle it and continue with independent work.\n\nThe owner reviews candidates with `memoria review` and activates or rejects them with `memoria approve <id>` / `memoria reject <id>`. Agents cannot approve records.\n";
