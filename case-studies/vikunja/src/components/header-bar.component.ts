import type { Locator, Page } from '@playwright/test';
import type { IdentifiableComponent } from '@contracts/identifiable-component.contract';

export class HeaderBarComponent implements IdentifiableComponent {
  readonly root: Locator;
  readonly searchButton: Locator;
  readonly notificationsButton: Locator;
  readonly homeLink: Locator;
  readonly logoutButton: Locator;
  readonly quickSearchInput: Locator;

  constructor(private readonly page: Page) {
    this.root = this.page.locator('header, nav').first();
    this.searchButton = this.page.getByRole('button', { name: /open the search\/quick action bar/i });
    this.notificationsButton = this.page.getByRole('button', { name: /notifications/i });
    this.homeLink = this.page.getByRole('link', { name: /vikunja home/i });
    this.logoutButton = this.page.getByRole('button', { name: /logout/i });
    this.quickSearchInput = this.page.getByRole('textbox', { name: /search|jump|quick/i }).or(this.page.getByRole('dialog').getByRole('textbox')).first();
  }

  userMenuButton(username: string): Locator {
    return this.page.getByRole('button', { name: username });
  }

  async openUserMenu(username: string): Promise<void> {
    await this.userMenuButton(username).click();
  }

  async logout(username: string): Promise<void> {
    await this.openUserMenu(username);
    await this.logoutButton.click();
  }

  async openQuickSearch(): Promise<void> {
    await this.searchButton.click();
  }
}
