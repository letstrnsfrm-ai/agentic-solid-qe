import type { Locator, Page } from '@playwright/test';
import { SidebarNavComponent } from '@components/sidebar-nav.component';
import { TopbarComponent } from '@components/topbar.component';

/**
 * OrangeHRM Dashboard Page Object (SRP: composes SidebarNav & Topbar, zero expect()).
 */
export class DashboardPage {
  readonly sidebar: SidebarNavComponent;
  readonly topbar: TopbarComponent;
  readonly widgetCards: Locator;

  constructor(private readonly page: Page) {
    this.sidebar = new SidebarNavComponent(page);
    this.topbar = new TopbarComponent(page);
    this.widgetCards = page.locator('.orangehrm-dashboard-widget');
  }

  async open(): Promise<void> {
    await this.page.goto('/web/index.php/dashboard/index');
  }

  quickLaunchButton(actionName: string): Locator {
    return this.page.getByRole('button', { name: actionName, exact: true });
  }
}
