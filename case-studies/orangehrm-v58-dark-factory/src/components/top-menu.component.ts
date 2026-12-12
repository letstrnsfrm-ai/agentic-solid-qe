import type { Locator, Page } from '@playwright/test';
import type { StatelessHelperContract } from '@contracts/stateless-helper.contract';

/**
 * Module top menu: some tabs navigate directly, others open a dropdown
 * of `.oxd-topbar-body-nav-tab-link` items.
 */
export class TopMenu implements StatelessHelperContract {
  readonly stateless = true as const;

  constructor(private readonly page: Page) {}

  async tabNames(): Promise<string[]> {
    const tabs = this.page.locator('.oxd-topbar-body-nav-tab');
    await tabs.first().waitFor({ state: 'visible', timeout: 15_000 });
    return (await tabs.allTextContents()).map((t) => t.replace(/\s+/g, ' ').trim()).filter(Boolean);
  }

  async openTab(name: string): Promise<void> {
    await this.page.locator('.oxd-topbar-body-nav-tab', { hasText: name }).first().click();
  }

  async openDropdownItem(tab: string, item: string): Promise<void> {
    await this.openTab(tab);
    const link: Locator = this.page.locator('.oxd-topbar-body-nav-tab-link', { hasText: item }).first();
    await link.waitFor({ state: 'visible', timeout: 15_000 });
    await link.click();
  }

  async dropdownItems(tab: string): Promise<string[]> {
    await this.openTab(tab);
    const links = this.page.locator('.oxd-topbar-body-nav-tab-link');
    await links.first().waitFor({ state: 'visible', timeout: 15_000 });
    return (await links.allTextContents()).map((t) => t.trim()).filter(Boolean);
  }
}
