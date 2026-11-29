import type { Locator, Page } from '@playwright/test';
import type { IdentifiableComponent } from '@contracts/identifiable-component.contract';

/**
 * Atomic SRP Component (<= 150 lines, zero expect() calls).
 * Compiled from Session Tape 'dashboard-widgets-p0'.
 */
export class IndexSectionComponent implements IdentifiableComponent {
  readonly root: Locator;
  readonly dashboardHeading: Locator;
  readonly assignLeaveButton: Locator;
  readonly leaveListButton: Locator;
  readonly timesheetsButton: Locator;

  constructor(page: Page) {
    this.root = page.locator('body');
    this.dashboardHeading = this.root.getByRole("heading", { name: "Dashboard", exact: true });
    this.assignLeaveButton = this.root.getByRole("button", { name: "Assign Leave", exact: true });
    this.leaveListButton = this.root.getByRole("button", { name: "Leave List", exact: true });
    this.timesheetsButton = this.root.getByRole("button", { name: "Timesheets", exact: true });
  }
}
