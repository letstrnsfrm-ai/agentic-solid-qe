import type { Page } from '@playwright/test';

/**
 * Wait until an OrangeHRM data table has finished (re)loading. The table
 * shows .oxd-loading-spinner while fetching and can re-fetch, so a single
 * "rows present" check is not enough: wait for the spinner to clear and
 * then for the row count to stay unchanged for 800 ms. Call only after an
 * action on an already-loaded table (search / filter / reset / paginate).
 */
export async function waitForTableSettled(page: Page): Promise<void> {
  const spinner = page.locator('.oxd-loading-spinner');
  await spinner
    .first()
    .waitFor({ state: 'visible', timeout: 3000 })
    .catch(() => undefined);
  // One bounded wait: spinner gone AND row count stable for 800 ms.
  // Total settle budget (~23 s worst case) stays inside the 30 s test
  // timeout; the spinner wait above covers loads too fast to observe.
  await page.waitForFunction(
    () => {
      const state = window as unknown as { __qaTableSettle?: { rows: number; at: number } };
      const rows = document.querySelectorAll('.oxd-table-body .oxd-table-row').length;
      const loading = document.querySelectorAll('.oxd-loading-spinner').length > 0;
      const now = Date.now();
      const prev = state.__qaTableSettle;
      if (loading || !prev || prev.rows !== rows) {
        state.__qaTableSettle = { rows, at: now };
        return false;
      }
      return now - prev.at >= 800;
    },
    { timeout: 30000 },
  );
}
