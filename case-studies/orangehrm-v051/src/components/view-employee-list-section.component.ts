import type { Locator, Page } from '@playwright/test';
import type { IdentifiableComponent } from '@contracts/identifiable-component.contract';

/**
 * Atomic SRP Component (<= 150 lines, zero expect() calls).
 * Compiled from Session Tape 'pim-employees-p0'.
 */
export class ViewEmployeeListSectionComponent implements IdentifiableComponent {
  readonly root: Locator;
  readonly buzzLink: Locator;
  readonly addEmployeeLink: Locator;
  readonly employeeInformationHeading: Locator;

  constructor(page: Page) {
    this.root = page.locator('body');
    this.buzzLink = this.root.getByRole("link", { name: "Buzz", exact: true });
    this.addEmployeeLink = this.root.getByRole("link", { name: "Add Employee", exact: true });
    this.employeeInformationHeading = this.root.getByRole("heading", { name: "Employee Information", exact: true });
  }
}
