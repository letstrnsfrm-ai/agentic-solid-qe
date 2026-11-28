import type { Locator, Page } from '@playwright/test';
import type { IdentifiableComponent } from '@contracts/identifiable-component.contract';

/**
 * Left side-navigation component. One entry point for moving between the
 * OrangeHRM modules from any page.
 */
export class SideNav implements IdentifiableComponent {
  static readonly EXPECTED_MODULES = [
    'Admin', 'PIM', 'Leave', 'Time', 'Recruitment', 'My Info',
    'Performance', 'Dashboard', 'Directory', 'Maintenance', 'Claim', 'Buzz',
  ] as const;

  readonly root: Locator;
  readonly menuItems: Locator;
  readonly visibleMenuItems: Locator;
  readonly searchInput: Locator;

  constructor(page: Page) {
    this.root = page.locator('.oxd-sidepanel-body');
    this.menuItems = page.locator('.oxd-sidepanel-body .oxd-main-menu-item');
    this.visibleMenuItems = page.locator('.oxd-sidepanel-body .oxd-main-menu-item:visible');
    this.searchInput = page.locator('.oxd-sidepanel-body input[placeholder="Search"]');
  }

  async goTo(moduleName: string): Promise<void> {
    await this.menuItems.filter({ hasText: moduleName }).first().click();
  }

  async moduleNames(): Promise<string[]> {
    // allTextContents does not wait — make sure the nav has rendered first.
    await this.menuItems.first().waitFor({ state: 'visible' });
    return (await this.menuItems.allTextContents()).map((name) => name.trim());
  }

  async visibleModuleNames(): Promise<string[]> {
    await this.visibleMenuItems.first().waitFor({ state: 'visible' });
    return (await this.visibleMenuItems.allTextContents()).map((name) => name.trim());
  }

  async search(query: string): Promise<void> {
    await this.searchInput.fill(query);
  }
}
