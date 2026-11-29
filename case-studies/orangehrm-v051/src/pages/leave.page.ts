import type { Locator, Page } from '@playwright/test';
import { TopbarComponent } from '@components/topbar.component';

/**
 * OrangeHRM Leave Module Page Object (SRP: <= 250 lines, zero expect()).
 */
export class LeavePage {
  readonly topbar: TopbarComponent;
  readonly mainHeading: Locator;
  readonly applyTab: Locator;
  readonly myLeaveTab: Locator;
  readonly leaveListTab: Locator;
  readonly assignLeaveTab: Locator;
  readonly entitlementsMenu: Locator;
  readonly searchButton: Locator;
  readonly resetButton: Locator;
  readonly assignButton: Locator;
  readonly fieldErrors: Locator;
  readonly dateInputs: Locator;

  constructor(private readonly page: Page) {
    this.topbar = new TopbarComponent(page);
    this.mainHeading = page.locator('.oxd-table-filter-header-title h5, h6.orangehrm-main-title').first();
    this.applyTab = page.getByRole('link', { name: 'Apply', exact: true });
    this.myLeaveTab = page.getByRole('link', { name: 'My Leave', exact: true });
    this.leaveListTab = page.getByRole('link', { name: 'Leave List', exact: true });
    this.assignLeaveTab = page.getByRole('link', { name: 'Assign Leave', exact: true });
    this.entitlementsMenu = page.locator('nav[aria-label="Topbar Menu"] li', { hasText: 'Entitlements' });
    this.searchButton = page.getByRole('button', { name: 'Search', exact: true });
    this.resetButton = page.getByRole('button', { name: 'Reset', exact: true });
    this.assignButton = page.getByRole('button', { name: 'Assign', exact: true });
    this.fieldErrors = page.locator('.oxd-input-field-error-message');
    this.dateInputs = page.getByPlaceholder('yyyy-dd-mm');
  }

  async openLeaveList(): Promise<void> {
    await this.page.goto('/web/index.php/leave/viewLeaveList');
  }

  async openMyLeave(): Promise<void> {
    await this.page.goto('/web/index.php/leave/viewMyLeaveList');
  }

  async openApplyLeave(): Promise<void> {
    await this.page.goto('/web/index.php/leave/applyLeave');
  }

  async openAssignLeave(): Promise<void> {
    await this.page.goto('/web/index.php/leave/assignLeave');
  }
}
