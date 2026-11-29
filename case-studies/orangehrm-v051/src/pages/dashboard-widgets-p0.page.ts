import type { Page } from '@playwright/test';
import { MainSectionComponent } from "@components/main-section.component";
import { IndexSectionComponent } from "@components/index-section.component";

/**
 * Composed Page Object (SRP: zero expect() calls).
 * Compiled from Session Tape 'dashboard-widgets-p0'.
 */
export class DashboardWidgetsP0Page {
  readonly mainSection: MainSectionComponent;
  readonly indexSection: IndexSectionComponent;

  constructor(private readonly page: Page) {
    this.mainSection = new MainSectionComponent(page);
    this.indexSection = new IndexSectionComponent(page);
  }

  async open(routePath = "/"): Promise<void> {
    const resolved = routePath;
    await this.page.goto(resolved);
  }
}
