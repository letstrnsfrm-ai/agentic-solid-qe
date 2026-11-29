import type { Page } from '@playwright/test';
import { ViewSystemUsersSectionComponent } from "@components/view-system-users-section.component";

/**
 * Composed Page Object (SRP: zero expect() calls).
 * Compiled from Session Tape 'admin-users-p0'.
 */
export class AdminUsersP0Page {
  readonly viewSystemUsersSection: ViewSystemUsersSectionComponent;

  constructor(private readonly page: Page) {
    this.viewSystemUsersSection = new ViewSystemUsersSectionComponent(page);
  }

  async open(routePath = "/"): Promise<void> {
    const resolved = routePath;
    await this.page.goto(resolved);
  }
}
