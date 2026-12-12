import type { Locator, Page } from '@playwright/test';
import type { IdentifiableComponent } from '@contracts/identifiable-component.contract';
import { waitForTableSettled } from '@shared/ui/table-settle';

/**
 * OrangeHRM record list: "(N) Records Found" / "No Records Found" count
 * plus oxd table rows. Reads settle first (spinner + stable row count)
 * so shared-demo churn does not produce stale-row assertions.
 */
export class DataTable implements IdentifiableComponent {
  readonly root: Locator;

  constructor(private readonly page: Page) {
    this.root = page.locator('.oxd-table').first();
  }

  get rows(): Locator {
    return this.page.locator('.oxd-table-body .oxd-table-row');
  }

  get countTextLocator(): Locator {
    return this.page.locator('span.oxd-text', { hasText: /Records Found/ }).first();
  }

  async waitSettled(): Promise<number> {
    await this.countTextLocator.waitFor({ state: 'visible', timeout: 20_000 }).catch(() => undefined);
    return waitForTableSettled(this.page, this.rows, {
      spinner: this.page.locator('.oxd-loading-spinner'),
      emptyState: this.page.locator('span.oxd-text', { hasText: 'No Records Found' }),
      timeoutMs: 20_000,
    });
  }

  async countText(): Promise<string> {
    await this.waitSettled();
    return (await this.countTextLocator.textContent().catch(() => ''))?.trim() ?? '';
  }

  /** Parsed record total, or 0 for the empty state, or -1 when unreadable. */
  async recordTotal(): Promise<number> {
    const text = await this.countText();
    if (/No Records Found/i.test(text)) return 0;
    const m = text.match(/\((\d+)\)/);
    return m ? Number(m[1]) : -1;
  }

  async rowTexts(): Promise<string[]> {
    await this.waitSettled();
    return (await this.rows.allTextContents()).map((t) => t.replace(/\s+/g, ' ').trim());
  }

  async firstRowText(): Promise<string> {
    const texts = await this.rowTexts();
    return texts[0] ?? '';
  }

  async clickSearch(): Promise<void> {
    await this.page.getByRole('button', { name: 'Search' }).click();
    await this.waitSettled();
  }

  async clickReset(): Promise<void> {
    await this.page.getByRole('button', { name: 'Reset' }).click();
    await this.waitSettled();
  }

  /** Bulk-delete the row whose text contains `marker` (oxd checkbox span pattern). */
  async deleteRowContaining(marker: string): Promise<boolean> {
    await this.waitSettled();
    const row = this.rows.filter({ hasText: marker }).first();
    if ((await row.count()) === 0) return false;
    await row.locator('.oxd-checkbox-input').first().click();
    await this.page.getByRole('button', { name: 'Delete Selected' }).click();
    await this.page.getByRole('button', { name: 'Yes, Delete' }).click();
    await this.waitSettled();
    return true;
  }
}
