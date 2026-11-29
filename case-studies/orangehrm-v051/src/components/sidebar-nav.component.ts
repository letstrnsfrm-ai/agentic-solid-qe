import type { Locator, Page } from '@playwright/test';
import type { IdentifiableComponent } from '@contracts/identifiable-component.contract';

/**
 * Atomic SRP Component for OrangeHRM Left Navigation Sidepanel (<= 150 lines, zero expect()).
 */
export class SidebarNavComponent implements IdentifiableComponent {
  readonly root: Locator;
  readonly searchInput: Locator;
  readonly collapseToggle: Locator;
  readonly menuLinks: Locator;

  constructor(page: Page) {
    this.root = page.getByRole('navigation', { name: 'Sidepanel' });
    this.searchInput = this.root.getByPlaceholder('Search');
    this.collapseToggle = this.root.locator('button.oxd-main-menu-button');
    this.menuLinks = this.root.locator('a.oxd-main-menu-item');
  }

  moduleLink(moduleName: string): Locator {
    return this.root.getByRole('link', { name: moduleName, exact: true });
  }

  async filterMenu(query: string): Promise<void> {
    await this.searchInput.fill(query);
  }

  async openModule(moduleName: string): Promise<void> {
    await this.moduleLink(moduleName).click();
  }
}
