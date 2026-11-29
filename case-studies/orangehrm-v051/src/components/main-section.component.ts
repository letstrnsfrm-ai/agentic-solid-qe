import type { Locator, Page } from '@playwright/test';
import type { IdentifiableComponent } from '@contracts/identifiable-component.contract';

/**
 * Atomic SRP Component (<= 150 lines, zero expect() calls).
 * Compiled from Session Tape 'dashboard-widgets-p0'.
 */
export class MainSectionComponent implements IdentifiableComponent {
  readonly root: Locator;

  constructor(page: Page) {
    this.root = page.locator('body');
  }
}
