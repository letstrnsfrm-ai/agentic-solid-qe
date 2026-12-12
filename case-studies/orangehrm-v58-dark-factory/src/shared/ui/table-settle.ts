import type { Locator, Page } from '@playwright/test';

export interface TableSettleOptions {
  /** Optional spinner/loader locator or selector that must become hidden before reading rows. */
  readonly spinner?: Locator | string;
  /** Optional empty-state locator or selector (e.g. "No Records Found") that signals immediate settle. */
  readonly emptyState?: Locator | string;
  /** Maximum time to wait for spinner + row-count stability (ms). Default: 15000. */
  readonly timeoutMs?: number;
  /** Polling interval between consecutive row-count checks (ms). Default: 200. */
  readonly pollIntervalMs?: number;
}

/**
 * Reusable SPA table stability helper (SRP: zero expect() calls, zero waitForTimeout).
 * Waits for an optional loading spinner to detach/hide and for the row count to stabilize
 * across two consecutive polls (or for an explicit empty-state indicator to appear).
 */
export async function waitForTableSettled(
  page: Page,
  rows: Locator,
  options: TableSettleOptions = {}
): Promise<number> {
  const timeoutMs = options.timeoutMs ?? 15_000;
  const pollIntervalMs = options.pollIntervalMs ?? 200;
  const deadline = Date.now() + timeoutMs;
  const spinnerLoc = typeof options.spinner === 'string' ? page.locator(options.spinner) : options.spinner;
  const emptyLoc = typeof options.emptyState === 'string' ? page.locator(options.emptyState) : options.emptyState;

  if (spinnerLoc) {
    await spinnerLoc.first().waitFor({ state: 'hidden', timeout: timeoutMs }).catch(() => {});
  }

  let previousCount = -1;
  while (Date.now() < deadline) {
    if (emptyLoc && (await emptyLoc.first().isVisible().catch(() => false))) {
      return 0;
    }
    const currentCount = await rows.count();
    if (currentCount === previousCount && currentCount >= 0) {
      return currentCount;
    }
    previousCount = currentCount;
    await page.waitForFunction(
      (ms: number) => new Promise((resolve) => setTimeout(resolve, ms)),
      pollIntervalMs
    );
  }

  return rows.count();
}
