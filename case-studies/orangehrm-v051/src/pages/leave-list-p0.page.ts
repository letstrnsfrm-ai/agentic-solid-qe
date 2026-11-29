import type { Page } from '@playwright/test';
import { ViewLeaveListSectionComponent } from "@components/view-leave-list-section.component";

/**
 * Composed Page Object (SRP: zero expect() calls).
 * Compiled from Session Tape 'leave-list-p0'.
 */
export class LeaveListP0Page {
  readonly viewLeaveListSection: ViewLeaveListSectionComponent;

  constructor(private readonly page: Page) {
    this.viewLeaveListSection = new ViewLeaveListSectionComponent(page);
  }

  async open(routePath = "/"): Promise<void> {
    const resolved = routePath;
    await this.page.goto(resolved);
  }
}
