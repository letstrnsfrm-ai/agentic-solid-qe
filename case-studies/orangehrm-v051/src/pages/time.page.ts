import type { Locator, Page } from '@playwright/test';
import { TopbarComponent } from '@components/topbar.component';

/**
 * OrangeHRM Time Module Page Object (SRP: <= 250 lines, zero expect()).
 */
export class TimePage {
  readonly topbar: TopbarComponent;
  readonly mainHeading: Locator;
  readonly employeeHintInput: Locator;
  readonly viewButton: Locator;
  readonly fieldErrors: Locator;
  readonly tableBody: Locator;
  readonly addButton: Locator;

  constructor(private readonly page: Page) {
    this.topbar = new TopbarComponent(page);
    this.mainHeading = page.locator('h6.orangehrm-main-title, .oxd-table-filter-header-title h5').first();
    this.employeeHintInput = page.getByPlaceholder('Type for hints...');
    this.viewButton = page.getByRole('button', { name: 'View', exact: true });
    this.fieldErrors = page.locator('.oxd-input-field-error-message');
    this.tableBody = page.locator('.oxd-table-body');
    this.addButton = page.getByRole('button', { name: /Add/i });
  }

  async openEmployeeTimesheets(): Promise<void> {
    await this.page.goto('/web/index.php/time/viewEmployeeTimesheet');
  }

  async openMyTimesheet(): Promise<void> {
    await this.page.goto('/web/index.php/time/viewMyTimesheet');
  }

  async openMyAttendanceRecords(): Promise<void> {
    await this.page.goto('/web/index.php/attendance/viewMyAttendanceRecord');
  }

  async openCustomers(): Promise<void> {
    await this.page.goto('/web/index.php/time/viewCustomers');
  }

  async openProjects(): Promise<void> {
    await this.page.goto('/web/index.php/time/viewProjects');
  }
}
