import type { Locator, Page } from '@playwright/test';
import { TopbarComponent } from '@components/topbar.component';

/**
 * OrangeHRM Directory Module Page Object (SRP: <= 250 lines, zero expect()).
 */
export class DirectoryPage {
  readonly topbar: TopbarComponent;
  readonly filterHeading: Locator;
  readonly employeeHintInput: Locator;
  readonly searchButton: Locator;
  readonly resetButton: Locator;
  readonly directoryCards: Locator;
  readonly detailCard: Locator;

  constructor(private readonly page: Page) {
    this.topbar = new TopbarComponent(page);
    this.filterHeading = page.locator('.oxd-table-filter-header-title h5').first();
    this.employeeHintInput = page.getByPlaceholder('Type for hints...');
    this.searchButton = page.getByRole('button', { name: 'Search', exact: true });
    this.resetButton = page.getByRole('button', { name: 'Reset', exact: true });
    this.directoryCards = page.locator('.orangehrm-directory-card');
    this.detailCard = page.locator('.orangehrm-corporate-directory-sidebar');
  }

  async open(): Promise<void> {
    await this.page.goto('/web/index.php/directory/viewDirectory');
  }
}
