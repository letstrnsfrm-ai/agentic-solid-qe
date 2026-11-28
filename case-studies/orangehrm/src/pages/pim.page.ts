import type { Locator, Page } from '@playwright/test';

/**
 * PIM Employee List page orchestrator (list + table + top menu).
 * Locators and navigation only — no assertions.
 */
export class PimPage {
  readonly heading: Locator;
  readonly recordCount: Locator;
  readonly rows: Locator;
  readonly noRecords: Locator;
  readonly addButton: Locator;
  readonly paginationBar: Locator;

  constructor(private readonly page: Page) {
    this.heading = page.locator('h6.oxd-text', { hasText: 'PIM' });
    // Unanchored: the span's rendered text carries a leading space
    // (" (4) Records Found"), which an anchored regex would miss.
    this.recordCount = page.locator('span.oxd-text', { hasText: /\(\d+\) Records? Found/ });
    this.rows = page.locator('.oxd-table-body .oxd-table-row');
    this.noRecords = page.locator('.oxd-text', { hasText: 'No Records Found' }).first();
    this.addButton = page.getByRole('button', { name: 'Add' });
    this.paginationBar = page.locator('.oxd-pagination');
  }

  async open(): Promise<void> {
    // The shared demo is slow under concurrent load; allow a longer
    // navigation budget than the config default (15s).
    await this.page.goto('/web/index.php/pim/viewEmployeeList', { timeout: 60000 });
  }

  topMenuTab(name: string): Locator {
    return this.page.locator('.oxd-topbar-body-nav-tab-item', { hasText: name });
  }

  async openReports(): Promise<void> {
    await this.topMenuTab('Reports').click();
  }

  async openConfiguration(option: string): Promise<void> {
    await this.topMenuTab('Configuration').click();
    await this.page.locator('a.oxd-topbar-body-nav-tab-link', { hasText: option }).first().click();
  }

  async openAddEmployee(): Promise<void> {
    await this.topMenuTab('Add Employee').click();
  }

  /** Text of one table column (1-based cell index) across all visible rows. */
  async columnValues(cellIndex: number): Promise<string[]> {
    const cells = this.rows.locator(`.oxd-table-cell:nth-child(${cellIndex})`);
    await cells.first().waitFor({ state: 'visible', timeout: 10000 });
    // The table re-renders after Search; a read landing in the reload gap
    // comes back empty even though the wait above succeeded on the stale
    // rows, so re-read until values appear (bounded).
    for (let attempt = 0; attempt < 5; attempt++) {
      const values = (await cells.allTextContents()).map((text) => text.trim());
      if (values.length > 0) return values;
      await cells.first().waitFor({ state: 'visible', timeout: 10000 });
    }
    return [];
  }

  /** Employment Status is the 6th cell of each row. */
  async employmentStatuses(): Promise<string[]> {
    return this.columnValues(6);
  }

  /** Job Title is the 5th cell of each row. */
  async jobTitles(): Promise<string[]> {
    return this.columnValues(5);
  }

  async recordCountText(): Promise<string> {
    await this.recordCount.first().waitFor({ state: 'visible' });
    return (await this.recordCount.first().textContent())?.trim() ?? '';
  }

  /** Trimmed texts of the first visible row's cells. */
  async firstRowCellTexts(): Promise<string[]> {
    await this.rows.first().waitFor({ state: 'visible' });
    return (await this.rows.first().locator('.oxd-table-cell').allTextContents()).map((text) => text.trim());
  }
}
