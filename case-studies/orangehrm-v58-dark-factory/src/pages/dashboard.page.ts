import type { Locator, Page } from '@playwright/test';

export class DashboardPage {
  readonly heading: Locator;
  private readonly widgets: Locator;

  constructor(private readonly page: Page) {
    this.heading = page.locator('h6.oxd-text', { hasText: 'Dashboard' }).first();
    this.widgets = page.locator('.orangehrm-dashboard-widget');
  }

  async goto(): Promise<void> {
    await this.page.goto('/web/index.php/dashboard/index');
    await this.heading.waitFor({ state: 'visible', timeout: 30_000 });
  }

  async waitLoaded(): Promise<void> {
    await this.heading.waitFor({ state: 'visible', timeout: 30_000 });
  }

  private widget(name: string): Locator {
    return this.widgets.filter({ hasText: name }).first();
  }

  async widgetTitles(): Promise<string[]> {
    await this.widgets.first().waitFor({ state: 'visible', timeout: 20_000 });
    const titles = this.page.locator('.orangehrm-dashboard-widget-name, .orangehrm-dashboard-widget h6, .orangehrm-dashboard-widget .oxd-text--h6');
    const texts = (await titles.allTextContents()).map((t) => t.trim()).filter(Boolean);
    return [...new Set(texts)];
  }

  async widgetText(name: string): Promise<string> {
    const w = this.widget(name);
    await w.waitFor({ state: 'visible', timeout: 20_000 });
    return ((await w.textContent()) ?? '').replace(/\s+/g, ' ').trim();
  }

  /** Quick Launch shortcuts currently offered (demo state churns: 0 in v2/v3, 6 on 12 Dec). */
  async quickLaunchItems(): Promise<string[]> {
    const w = this.widget('Quick Launch');
    await w.waitFor({ state: 'visible', timeout: 20_000 });
    const items = w.locator('.oxd-grid-item, .orangehrm-quick-launch-card');
    return (await items.allTextContents()).map((t) => t.replace(/\s+/g, ' ').trim()).filter(Boolean);
  }

  async myActionsState(): Promise<string> {
    return this.widgetText('My Actions');
  }

  async timeAtWorkState(): Promise<string> {
    return this.widgetText('Time at Work');
  }
}
