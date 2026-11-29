import type { Locator, Page } from '@playwright/test';
import type { IdentifiableComponent } from '@contracts/identifiable-component.contract';

/**
 * Atomic SRP Component (<= 150 lines, zero expect() calls).
 * Compiled from Session Tape 'leave-list-p0'.
 */
export class ViewLeaveListSectionComponent implements IdentifiableComponent {
  readonly root: Locator;
  readonly myLeaveLink: Locator;
  readonly leaveListHeading: Locator;

  constructor(page: Page) {
    this.root = page.locator('body');
    this.myLeaveLink = this.root.getByRole("link", { name: "My Leave", exact: true });
    this.leaveListHeading = this.root.getByRole("heading", { name: "Leave List", exact: true });
  }
}
