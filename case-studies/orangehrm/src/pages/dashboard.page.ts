import type { Locator, Page } from '@playwright/test';

/**
 * Dashboard page orchestrator. Locators and navigation only — no assertions.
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

  async quickLaunch(label: string): Promise<void> {
    // Each shortcut is a grid-item card (icon button + heading); click the
    // card itself — the heading text alone has no click handler.
    await this.quickLaunchWidget.locator('.oxd-grid-item', { hasText: label }).first().click();
  }

  async logout(): Promise<void> {
    await this.userMenu.click();
    await this.page.getByRole('menuitem', { name: 'Logout' }).click();
  }
}
