import type { Locator, Page } from '@playwright/test';
import { SidebarNavComponent } from '@components/sidebar-nav.component';
import { TopbarComponent } from '@components/topbar.component';

/**
 * OrangeHRM PIM Employee List & Add Employee Page Object (SRP: zero expect()).
 */
export class PimPage {
  readonly sidebar: SidebarNavComponent;
  readonly topbar: TopbarComponent;
  readonly employeeInfoHeading: Locator;
  readonly employeeIdInput: Locator;
  readonly searchButton: Locator;
  readonly resetButton: Locator;
  readonly addEmployeeTab: Locator;
  readonly addEmployeeHeading: Locator;
  readonly firstNameInput: Locator;
  readonly lastNameInput: Locator;
  readonly saveButton: Locator;
  readonly fieldErrors: Locator;
  readonly tableRows: Locator;
  readonly recordsFoundHeader: Locator;

  constructor(private readonly page: Page) {
    this.sidebar = new SidebarNavComponent(page);
    this.topbar = new TopbarComponent(page);
    this.employeeInfoHeading = page.getByRole('heading', { name: 'Employee Information', exact: true });
    this.employeeIdInput = page.locator('.oxd-input-group', { hasText: 'Employee Id' }).locator('input');
    this.searchButton = page.getByRole('button', { name: 'Search', exact: true });
    this.resetButton = page.getByRole('button', { name: 'Reset', exact: true });
    this.addEmployeeTab = page.getByRole('link', { name: 'Add Employee', exact: true });
    this.addEmployeeHeading = page.getByRole('heading', { name: 'Add Employee', exact: true });
    this.firstNameInput = page.getByPlaceholder('First Name');
    this.lastNameInput = page.getByPlaceholder('Last Name');
    this.saveButton = page.getByRole('button', { name: 'Save', exact: true });
    this.fieldErrors = page.locator('.oxd-input-field-error-message');
    this.tableRows = page.locator('.oxd-table-body .oxd-table-card');
    this.recordsFoundHeader = page.locator('.orangehrm-horizontal-padding span.oxd-text');
  }

  async openEmployeeList(): Promise<void> {
    await this.page.goto('/web/index.php/pim/viewEmployeeList');
  }

  async openAddEmployee(): Promise<void> {
    await this.page.goto('/web/index.php/pim/addEmployee');
  }

  async searchByEmployeeId(employeeId: string): Promise<void> {
    await this.employeeIdInput.fill(employeeId);
    await this.searchButton.click();
  }
}
