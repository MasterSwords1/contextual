import { type MemoriaContext } from "./memoria.js";
export interface HookInput {
    hook_event_name?: string;
    session_id?: string;
    transcript_path?: string | null;
    cwd?: string;
    tool_name?: string;
    tool_use_id?: string;
    tool_input?: unknown;
    prompt?: string;
    source?: string;
    trigger?: string;
    [k: string]: unknown;
}
export interface HookResult {
    exitCode: number;
    stdout: string;
}
export declare function projectDirFor(input: HookInput): string;
export declare function memoryDirFor(input: HookInput, override?: string): string;
export interface HookOptions {
    /** Override the memory directory (tests). */
    dir?: string;
    /**
     * Override the read-only Memoria bridge. `null` or `false` disables it;
     * a function or pre-fetched context replaces the default CLI bridge.
     */
    memoria?: MemoriaContext | null | false | ((projectDir: string) => Promise<MemoriaContext | null>);
}
export declare function runHook(input: HookInput, opts?: HookOptions): Promise<HookResult>;
export declare function main(): Promise<void>;
