import type { Locator, Page } from '@playwright/test';
import type { IdentifiableComponent } from '@contracts/identifiable-component.contract';

/**
 * Atomic SRP Component (<= 150 lines, zero expect() calls).
 * Compiled from Session Tape 'admin-users-p0'.
 */
export class ViewSystemUsersSectionComponent implements IdentifiableComponent {
  readonly root: Locator;
  readonly textbox2: Locator;
  readonly searchButton: Locator;
  readonly systemUsersHeading: Locator;

  constructor(page: Page) {
    this.root = page.locator('body');
    this.textbox2 = this.root.getByRole("textbox").nth(1);
    this.searchButton = this.root.getByRole("button", { name: "Search", exact: true });
    this.systemUsersHeading = this.root.getByRole("heading", { name: "System Users", exact: true });
  }
}
