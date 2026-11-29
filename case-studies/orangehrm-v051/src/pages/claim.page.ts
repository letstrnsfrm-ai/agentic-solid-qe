import type { Locator, Page } from '@playwright/test';
import { TopbarComponent } from '@components/topbar.component';

/**
 * OrangeHRM Claim Module Page Object (SRP: <= 250 lines, zero expect()).
 */
export class ClaimPage {
  readonly topbar: TopbarComponent;
  readonly mainHeading: Locator;
  readonly createButton: Locator;
  readonly searchButton: Locator;
  readonly resetButton: Locator;
  readonly fieldErrors: Locator;

  constructor(private readonly page: Page) {
    this.topbar = new TopbarComponent(page);
    this.mainHeading = page.locator('.oxd-table-filter-header-title h5, h6.orangehrm-main-title').first();
    this.createButton = page.getByRole('button', { name: 'Create', exact: true });
    this.searchButton = page.getByRole('button', { name: 'Search', exact: true });
    this.resetButton = page.getByRole('button', { name: 'Reset', exact: true });
    this.fieldErrors = page.locator('.oxd-input-field-error-message');
  }

  async openEmployeeClaims(): Promise<void> {
    await this.page.goto('/web/index.php/claim/viewAssignClaim');
  }

  async openSubmitClaim(): Promise<void> {
    await this.page.goto('/web/index.php/claim/submitClaim');
  }

  async openMyClaims(): Promise<void> {
    await this.page.goto('/web/index.php/claim/viewClaim');
  }

  async openAssignClaim(): Promise<void> {
    await this.page.goto('/web/index.php/claim/assignClaim');
  }

  async openEvents(): Promise<void> {
    await this.page.goto('/web/index.php/claim/viewEvents');
  }
}
