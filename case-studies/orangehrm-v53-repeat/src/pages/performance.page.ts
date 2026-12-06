import type { Locator, Page } from '@playwright/test';
import { Dropdown } from '@components/dropdown.component';

/**
 * Performance page orchestrator. Locators and navigation/actions only — no
 * assertions. The Manage Reviews search form holds, in order, the Job Title,
 * Sub Unit, Include and Review Status dropdowns. Top-bar tabs are
 * `.oxd-topbar-body-nav-tab-item` links; Configure opens a submenu with
 * KPIs / Trackers links.
 *
 * Probed 5 Dec 2026: zero performance reviews exist on the demo, so the
 * employee-filter test honestly asserts an empty result.
 */
export class PerformancePage {
  readonly heading: Locator;
  readonly manageReviewsHeading: Locator;
  readonly employeeInput: Locator;
  readonly searchButton: Locator;
  readonly resetButton: Locator;
  readonly noRecords: Locator;
  readonly recordCount: Locator;
  private readonly dropdown: Dropdown;
  private readonly searchForm: Locator;

  constructor(private readonly page: Page) {
    this.dropdown = new Dropdown(page);
    this.heading = page.locator('h6.oxd-text', { hasText: 'Performance' });
    this.manageReviewsHeading = page.locator('h6.oxd-text', { hasText: 'Manage Reviews' });
    this.employeeInput = page.locator('input[placeholder="Type for hints..."]');
    this.searchForm = page.locator('form', { has: this.employeeInput });
    this.searchButton = this.searchForm.locator('button[type="submit"]', { hasText: 'Search' });
    // Reset is type="reset" on this form (probed live), so match by text, not type.
    this.resetButton = this.searchForm.locator('button', { hasText: 'Reset' });
    this.noRecords = page.getByText('No Records Found');
    this.recordCount = page.getByText(/\(\d+\) Record(s)? Found/);
  }

  async open(): Promise<void> {
    await this.page.goto('/web/index.php/performance/searchEvaluatePerformanceReview');
  }

  /** A top-bar tab (Configure, Manage Reviews, My Trackers, Employee Trackers). */
  topbarTab(name: string): Locator {
    return this.page.locator('.oxd-topbar-body-nav-tab-item', { hasText: name });
  }

  async openMyTrackers(): Promise<void> {
    await this.topbarTab('My Trackers').click();
  }

  async openEmployeeTrackers(): Promise<void> {
    await this.topbarTab('Employee Trackers').click();
  }

  async openKpis(): Promise<void> {
    await this.page.locator('.oxd-topbar-body-nav-tab', { hasText: 'Configure' }).click();
    await this.page.locator('.oxd-topbar-body-nav-tab-link', { hasText: 'KPIs' }).click();
  }

  /** A heading on a sub-page (h6 on some pages, h5 on others — probed live). */
  subHeading(name: string): Locator {
    return this.page.locator('h5.oxd-text, h6.oxd-text', { hasText: name });
  }

  /** The Manage Reviews search dropdowns, in page order. */
  private searchDropdown(index: number): Locator {
    return this.searchForm.locator('.oxd-select-text').nth(index);
  }

  async selectJobTitle(option: string): Promise<void> {
    await this.dropdown.select(this.searchDropdown(0), option);
  }

  async selectReviewStatus(option: string): Promise<void> {
    await this.dropdown.select(this.searchDropdown(3), option);
  }

  async searchByEmployee(query: string, option: string): Promise<void> {
    await this.dropdown.selectAutocomplete(this.employeeInput, query, option);
  }

  async search(): Promise<void> {
    await this.searchButton.click();
  }

  async reset(): Promise<void> {
    await this.resetButton.click();
  }

  async employeeFilterValue(): Promise<string> {
    return this.employeeInput.inputValue();
  }

  async recordCountText(): Promise<string> {
    return (await this.recordCount.first().textContent())?.trim() ?? '';
  }
}
