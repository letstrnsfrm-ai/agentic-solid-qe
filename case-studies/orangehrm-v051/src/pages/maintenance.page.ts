import type { Locator, Page } from '@playwright/test';
import { TopbarComponent } from '@components/topbar.component';

/**
 * OrangeHRM Maintenance Password Gate & Support Page Object (SRP: <= 250 lines, zero expect()).
 */
export class MaintenancePage {
  readonly topbar: TopbarComponent;
  readonly heading: Locator;
  readonly passwordInput: Locator;
  readonly confirmButton: Locator;
  readonly cancelButton: Locator;
  readonly errorAlert: Locator;
  readonly fieldErrors: Locator;
  readonly supportTitle: Locator;

  constructor(private readonly page: Page) {
    this.topbar = new TopbarComponent(page);
    this.heading = page.getByRole('heading').first();
    this.passwordInput = page.locator('input[name="password"]');
    this.confirmButton = page.getByRole('button', { name: 'Confirm', exact: true });
    this.cancelButton = page.getByRole('button', { name: 'Cancel', exact: true });
    this.errorAlert = page.getByRole('alert');
    this.fieldErrors = page.locator('.oxd-input-field-error-message');
    this.supportTitle = page.locator('h6.orangehrm-main-title').first();
  }

  async openMaintenance(): Promise<void> {
    await this.page.goto('/web/index.php/maintenance/viewMaintenanceModule');
  }

  async openSupport(): Promise<void> {
    await this.page.goto('/web/index.php/help/support');
  }
}
