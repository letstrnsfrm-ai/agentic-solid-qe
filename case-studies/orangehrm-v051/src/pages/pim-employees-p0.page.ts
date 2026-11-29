import type { Page } from '@playwright/test';
import { ViewEmployeeListSectionComponent } from "@components/view-employee-list-section.component";

/**
 * Composed Page Object (SRP: zero expect() calls).
 * Compiled from Session Tape 'pim-employees-p0'.
 */
export class PimEmployeesP0Page {
  readonly viewEmployeeListSection: ViewEmployeeListSectionComponent;

  constructor(private readonly page: Page) {
    this.viewEmployeeListSection = new ViewEmployeeListSectionComponent(page);
  }

  async open(routePath = "/"): Promise<void> {
    const resolved = routePath;
    await this.page.goto(resolved);
  }
}
