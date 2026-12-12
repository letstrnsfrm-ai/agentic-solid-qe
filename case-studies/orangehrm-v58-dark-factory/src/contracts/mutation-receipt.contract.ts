/**
 * ISP/DIP Contract for Correlated In-Flight UI Mutation Receipts.
 *
 * Mutating Component/Page actions (submit, save, bind, endorse, approve, delete)
 * capture the correlated `page.waitForResponse(...)` inside `src/` (zero `expect()`
 * in `src/`) and return a typed `MutationReceipt<T>` so Playwright specs can assert
 * HTTP status, payload parity, and latency SLA without raw URLs or `page.waitForResponse`
 * leaking into `tests/*.spec.ts`.
 */
export interface MutationReceipt<T = Record<string, unknown>> {
  readonly status: number;
  readonly ok: boolean;
  readonly protocolOk?: boolean;
  readonly rpcError?: string | null;
  readonly method: string;
  readonly url: string;
  readonly body: T | null;
  readonly latencyMs: number;
}
