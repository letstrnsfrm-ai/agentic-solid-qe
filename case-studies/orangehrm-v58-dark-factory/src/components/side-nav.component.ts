import type { Locator, Page } from '@playwright/test';
import type { IdentifiableComponent } from '@contracts/identifiable-component.contract';

/** Left module navigation present on every authenticated page. */
export class SideNav implements IdentifiableComponent {
  readonly root: Locator;

  constructor(private readonly page: Page) {
    this.root = page.locator('.oxd-sidepanel');
  }

  async moduleNames(): Promise<string[]> {
    const items = this.root.locator('.oxd-main-menu-item');
    await items.first().waitFor({ state: 'visible', timeout: 15_000 });
    return (await items.allTextContents()).map((t) => t.trim()).filter(Boolean);
  }

  async searchModules(term: string): Promise<string[]> {
    await this.root.locator('input[placeholder="Search"]').fill(term);
    await this.page.waitForFunction(
      (ms: number) => new Promise((resolve) => setTimeout(resolve, ms)),
      500,
    );
    return (await this.root.locator('.oxd-main-menu-item').allTextContents())
      .map((t) => t.trim())
      .filter(Boolean);
  }

  async openModule(name: string): Promise<void> {
    await this.root.locator('.oxd-main-menu-item', { hasText: name }).first().click();
  }

  async personaMenuName(): Promise<string> {
    const name = this.page.locator('.oxd-userdropdown-name');
    await name.waitFor({ state: 'visible', timeout: 15_000 });
    return (await name.textContent())?.trim() ?? '';
  }

  async logout(): Promise<void> {
    await this.page.locator('.oxd-userdropdown-tab').click();
    await this.page.getByRole('menuitem', { name: 'Logout' }).click();
  }
}
