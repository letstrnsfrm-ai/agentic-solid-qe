import type { Page } from '@playwright/test';
import { DataTable } from '@components/data-table.component';
import { EmployeeSearch } from '@components/employee-search.component';
import { TopMenu } from '@components/top-menu.component';

export class PerformancePage {
  readonly table: DataTable;
  private readonly topMenu: TopMenu;

  constructor(private readonly page: Page) {
    this.table = new DataTable(page);
    this.topMenu = new TopMenu(page);
  }

  async gotoReviews(): Promise<void> {
    await this.page.goto('/web/index.php/performance/searchEvaluatePerformanceReview');
    await this.table.waitSettled();
  }

  async searchReviewsByEmployee(name: string): Promise<string | null> {
    const picked = await new EmployeeSearch(this.page).pickEmployee(name);
    if (picked) await this.table.clickSearch();
    return picked;
  }

  async searchReviewsNoMatch(term: string): Promise<string[]> {
    return new EmployeeSearch(this.page).suggestionsFor(term);
  }

  async gotoMyTrackers(): Promise<string> {
    await this.page.goto('/web/index.php/performance/viewMyPerformanceTrackerList');
    await this.page.getByText('My Performance Trackers').first().waitFor({ state: 'visible', timeout: 20_000 });
    await this.table.waitSettled();
    return this.table.countText();
  }

  async gotoEmployeeTrackers(): Promise<string> {
    await this.page.goto('/web/index.php/performance/viewEmployeePerformanceTrackerList');
    await this.page
      .locator('.oxd-loading-spinner')
      .first()
      .waitFor({ state: 'detached', timeout: 15_000 })
      .catch(() => undefined);
    return ((await this.page.locator('body').innerText()) ?? '').replace(/\s+/g, ' ');
  }

  async openKpis(): Promise<string> {
    await this.topMenu.openDropdownItem('Configure', 'KPIs');
    await this.page.waitForURL(/viewKpiList/, { timeout: 20_000 });
    await this.table.waitSettled();
    return this.table.countText();
  }
}
