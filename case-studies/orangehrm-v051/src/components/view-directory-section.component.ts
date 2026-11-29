import type { Locator, Page } from '@playwright/test';
import type { IdentifiableComponent } from '@contracts/identifiable-component.contract';

/**
 * Atomic SRP Component (<= 150 lines, zero expect() calls).
 * Compiled from Session Tape 'directory-search-p0'.
 */
export class ViewDirectorySectionComponent implements IdentifiableComponent {
  readonly root: Locator;
  readonly searchButton: Locator;
  readonly directoryHeading: Locator;

  constructor(page: Page) {
    this.root = page.locator('body');
    this.searchButton = this.root.getByRole("button", { name: "Search", exact: true });
    this.directoryHeading = this.root.getByRole("heading", { name: "Directory", exact: true }).nth(1);
  }
}
