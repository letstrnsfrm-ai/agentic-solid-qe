import type { Locator, Page } from '@playwright/test';
import { TopbarComponent } from '@components/topbar.component';

/**
 * OrangeHRM Performance Module Page Object (SRP: <= 250 lines, zero expect()).
 */
export class PerformancePage {
  readonly topbar: TopbarComponent;
  readonly filterHeading: Locator;
  readonly mainHeading: Locator;
  readonly searchButton: Locator;
  readonly resetButton: Locator;
  readonly addButton: Locator;

  constructor(private readonly page: Page) {
    this.topbar = new TopbarComponent(page);
    this.filterHeading = page.locator('.oxd-table-filter-header-title h5').first();
    this.mainHeading = page.locator('h6.orangehrm-main-title, .oxd-table-filter-header-title h5').first();
    this.searchButton = page.getByRole('button', { name: 'Search', exact: true });
    this.resetButton = page.getByRole('button', { name: 'Reset', exact: true });
    this.addButton = page.getByRole('button', { name: /Add/i });
  }

  async openManageReviews(): Promise<void> {
    await this.page.goto('/web/index.php/performance/searchEvaluatePerformanceReview');
  }

  async openMyReviews(): Promise<void> {
    await this.page.goto('/web/index.php/performance/myPerformanceReview');
  }

  async openEmployeeTrackers(): Promise<void> {
    await this.page.goto('/web/index.php/performance/viewEmployeePerformanceTrackerList');
  }

  async openKpis(): Promise<void> {
    await this.page.goto('/web/index.php/performance/searchKpi');
  }

  async openTrackers(): Promise<void> {
    await this.page.goto('/web/index.php/performance/viewPerformanceTracker');
  }
}
