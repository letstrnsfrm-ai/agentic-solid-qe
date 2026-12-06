import type { Locator, Page } from '@playwright/test';

/**
 * Dashboard page orchestrator. Locators and navigation only — no assertions.
 *
 * Probed 5 Dec 2026: the Quick Launch widget renders but holds NO shortcut
 * cards at all (the six shortcuts v1 saw are gone from the shared demo), so
 * quickLaunchItems() is the honest read — callers decide what an empty
 * widget means instead of the page pretending shortcuts exist.
 */
export class DashboardPage {
  readonly heading: Locator;
  readonly timeAtWorkWidget: Locator;
  readonly myActionsWidget: Locator;
  readonly quickLaunchWidget: Locator;
  readonly buzzWidget: Locator;
  readonly userMenu: Locator;

  constructor(private readonly page: Page) {
    // Inner sheet card (the outer grid item shares the class name, so scope
    // to the sheet to keep each widget locator unique).
    const widget = '.oxd-sheet.orangehrm-dashboard-widget';
    this.heading = page.locator('h6.oxd-text', { hasText: 'Dashboard' });
    this.timeAtWorkWidget = page.locator(widget, { hasText: 'Time at Work' });
    this.myActionsWidget = page.locator(widget, { hasText: 'My Actions' });
    this.quickLaunchWidget = page.locator(widget, { hasText: 'Quick Launch' });
    this.buzzWidget = page.locator(widget, { hasText: 'Buzz Latest Posts' });
    this.userMenu = page.locator('.oxd-userdropdown-tab');
  }

  async open(): Promise<void> {
    await this.page.goto('/web/index.php/dashboard/index');
  }

  /** Text of every Quick Launch shortcut card currently rendered (may be empty). */
  async quickLaunchItems(): Promise<string[]> {
    return (await this.quickLaunchWidget.locator('.oxd-grid-item').allTextContents()).map((text) =>
      text.trim(),
    );
  }

  /** Display name shown in the user menu — the live persona name, read at runtime. */
  async personaName(): Promise<string> {
    return (await this.userMenu.locator('.oxd-userdropdown-name').textContent())?.trim() ?? '';
  }

  async logout(): Promise<void> {
    await this.userMenu.click();
    await this.page.getByRole('menuitem', { name: 'Logout' }).click();
  }
}
