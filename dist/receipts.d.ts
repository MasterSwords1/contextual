export interface PendingReceipt {
    receipt: string;
    session: string;
    tool: string;
    at: string;
}
export declare const receiptsPath: (dir: string) => string;
export declare function spoolReceipt(dir: string, receipt: PendingReceipt): void;
export declare function takeReceipt(dir: string, tool: string, session?: string): PendingReceipt | null;
