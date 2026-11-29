import type { Locator, Page } from '@playwright/test';
import { TopbarComponent } from '@components/topbar.component';

/**
 * OrangeHRM Admin Lookups & Configuration Page Object (SRP: <= 250 lines, zero expect()).
 */
export class AdminLookupsPage {
  readonly topbar: TopbarComponent;
  readonly mainHeading: Locator;
  readonly addButton: Locator;
  readonly tableBody: Locator;

  constructor(private readonly page: Page) {
    this.topbar = new TopbarComponent(page);
    this.mainHeading = page.locator('h6.orangehrm-main-title').first();
    this.addButton = page.getByRole('button', { name: /Add/i });
    this.tableBody = page.locator('.oxd-table-body');
  }

  async openJobTitles(): Promise<void> {
    await this.page.goto('/web/index.php/admin/viewJobTitleList');
  }

  async openPayGrades(): Promise<void> {
    await this.page.goto('/web/index.php/admin/viewPayGrades');
  }

  async openEmploymentStatus(): Promise<void> {
    await this.page.goto('/web/index.php/admin/employmentStatus');
  }

  async openJobCategories(): Promise<void> {
    await this.page.goto('/web/index.php/admin/jobCategory');
  }

  async openWorkShifts(): Promise<void> {
    await this.page.goto('/web/index.php/admin/workShift');
  }

  async openNationalities(): Promise<void> {
    await this.page.goto('/web/index.php/admin/nationality');
  }
}
