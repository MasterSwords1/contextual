export declare const statePath: (root: string) => string;
/** Remember which project a harness session runs in. */
export declare function recordProject(root: string, session: string, project: string): void;
/** The project for a session, else the most recently seen project. */
export declare function projectFor(root: string, session?: string): string | undefined;
