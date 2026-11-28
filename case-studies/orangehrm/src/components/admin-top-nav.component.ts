import type { Locator, Page } from '@playwright/test';
import type { IdentifiableComponent } from '@contracts/identifiable-component.contract';

/**
 * Admin top-navigation component (User Management / Job / Organization /
 * Qualifications / Nationalities / ...). Locators and clicks only — no
 * assertions.
 */
export class AdminTopNav implements IdentifiableComponent {
  readonly root: Locator;
  readonly tabs: Locator;
  readonly subMenuLinks: Locator;

  constructor(page: Page) {
    this.root = page.locator('.oxd-topbar-body-nav');
    this.tabs = page.locator('.oxd-topbar-body-nav-tab');
    this.subMenuLinks = page.locator('.oxd-topbar-body-nav-tab-link');
  }

  /** Open a sub-page, e.g. openSubPage('Job', 'Job Titles'). */
  async openSubPage(tab: string, item: string): Promise<void> {
    await this.tabs.filter({ hasText: tab }).first().click();
    await this.subMenuLinks.filter({ hasText: item }).first().click();
  }

  /** Open a top-level tab with no sub-menu, e.g. 'Nationalities'. */
  async openTab(tab: string): Promise<void> {
    await this.tabs.filter({ hasText: tab }).first().click();
  }
}
