import type { Locator, Page } from '@playwright/test';
import type { IdentifiableComponent } from '@contracts/identifiable-component.contract';

/**
 * Atomic SRP Component for OrangeHRM Topbar Header & User Dropdown (<= 150 lines, zero expect()).
 */
export class TopbarComponent implements IdentifiableComponent {
  readonly root: Locator;
  readonly pageTitleHeading: Locator;
  readonly userDropdownTrigger: Locator;
  readonly userDropdownMenu: Locator;
  readonly aboutDialog: Locator;
  readonly aboutCloseButton: Locator;

  constructor(page: Page) {
    this.root = page.locator('header.oxd-topbar');
    this.pageTitleHeading = this.root.getByRole('heading').first();
    this.userDropdownTrigger = this.root.locator('.oxd-userdropdown-tab');
    this.userDropdownMenu = this.root.locator('.oxd-dropdown-menu');
    this.aboutDialog = page.getByRole('dialog');
    this.aboutCloseButton = this.aboutDialog.locator('button.oxd-dialog-close-button');
  }

  menuItem(label: string): Locator {
    return this.userDropdownMenu.getByRole('menuitem', { name: label, exact: true });
  }

  async openUserMenu(): Promise<void> {
    await this.userDropdownTrigger.click();
  }

  async logout(): Promise<void> {
    await this.openUserMenu();
    await this.menuItem('Logout').click();
  }

  async openAboutModal(): Promise<void> {
    await this.openUserMenu();
    await this.menuItem('About').click();
  }
}
