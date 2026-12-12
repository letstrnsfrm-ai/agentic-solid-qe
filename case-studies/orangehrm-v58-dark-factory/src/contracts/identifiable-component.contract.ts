import type { Locator } from '@playwright/test';

/**
 * Liskov Substitution Contract (LSP) for all atomic UI components.
 */
export interface IdentifiableComponent {
  readonly root: Locator;
}
