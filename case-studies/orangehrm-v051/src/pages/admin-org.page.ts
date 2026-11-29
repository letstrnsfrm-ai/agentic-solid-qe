import type { Locator, Page } from '@playwright/test';
import { TopbarComponent } from '@components/topbar.component';

/**
 * OrangeHRM Admin Organization & Qualifications Page Object (SRP: <= 250 lines, zero expect()).
 */
export class AdminOrgPage {
  readonly topbar: TopbarComponent;
  readonly mainHeading: Locator;
  readonly addButton: Locator;
  readonly searchButton: Locator;

  constructor(private readonly page: Page) {
    this.topbar = new TopbarComponent(page);
    this.mainHeading = page.locator('h6.orangehrm-main-title, .oxd-table-filter-header-title h5').first();
    this.addButton = page.getByRole('button', { name: /Add/i });
    this.searchButton = page.getByRole('button', { name: 'Search', exact: true });
  }

  async openGeneralInfo(): Promise<void> {
    await this.page.goto('/web/index.php/admin/viewOrganizationGeneralInformation');
  }

  async openLocations(): Promise<void> {
    await this.page.goto('/web/index.php/admin/viewLocations');
  }

  async openStructure(): Promise<void> {
    await this.page.goto('/web/index.php/admin/viewCompanyStructure');
  }

  async openSkills(): Promise<void> {
    await this.page.goto('/web/index.php/admin/viewSkills');
  }

  async openEducation(): Promise<void> {
    await this.page.goto('/web/index.php/admin/viewEducation');
  }
}
