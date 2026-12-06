import type { Locator, Page } from '@playwright/test';
import type { IdentifiableComponent } from '@contracts/identifiable-component.contract';
import { waitForTableSettled } from '@shared/ui/table-settle';

/**
 * System Users search form + results table component. Locators and actions
 * only — no assertions. Dropdowns are OrangeHRM custom selects: click the
 * select text, then click the option (class .oxd-select-option, probed live).
 */
export class SystemUsers implements IdentifiableComponent {
  readonly root: Locator;
  readonly usernameInput: Locator;
  readonly employeeNameInput: Locator;
  readonly roleDropdown: Locator;
  readonly statusDropdown: Locator;
  readonly searchButton: Locator;
  readonly resetButton: Locator;
  readonly addButton: Locator;
  readonly recordCount: Locator;
  readonly rows: Locator;
  readonly firstRow: Locator;

  constructor(private readonly page: Page) {
    // The page-content container is the common ancestor of both regions
    // this component drives (filter form in .oxd-table-filter, results
    // table in .orangehrm-paper-container) — verified live via DOM chain.
    this.root = page.locator('.orangehrm-background-container');
    const form = page.locator('.oxd-form');
    this.usernameInput = form.locator('input').first();
    // The form's inputs, in order: Username, Employee Name (autocomplete).
    this.employeeNameInput = form.locator('input').nth(1);
    // Two custom selects in the form, in order: User Role, Status.
    this.roleDropdown = form.locator('.oxd-select-text').first();
    this.statusDropdown = form.locator('.oxd-select-text').nth(1);
    this.searchButton = form.getByRole('button', { name: 'Search' });
    this.resetButton = form.getByRole('button', { name: 'Reset' });
    this.addButton = page.getByRole('button', { name: 'Add' });
    this.recordCount = page.locator('span.oxd-text', { hasText: /Records? Found|No Records Found/ });
    this.rows = page.locator('.oxd-table-body .oxd-table-row');
    this.firstRow = this.rows.first();
  }

  async selectFromDropdown(dropdown: Locator, option: string): Promise<void> {
    await dropdown.click();
    await this.page.locator('.oxd-select-option', { hasText: option }).first().click();
  }

  async searchByUsername(username: string): Promise<void> {
    await this.usernameInput.fill(username);
    await this.searchButton.click();
    await waitForTableSettled(this.page, this.rows);
  }

  async filterByRole(role: string): Promise<void> {
    await this.selectFromDropdown(this.roleDropdown, role);
    await this.searchButton.click();
    await waitForTableSettled(this.page, this.rows);
  }

  async filterByStatus(status: string): Promise<void> {
    await this.selectFromDropdown(this.statusDropdown, status);
    await this.searchButton.click();
    await waitForTableSettled(this.page, this.rows);
  }

  async reset(): Promise<void> {
    await this.resetButton.click();
    await waitForTableSettled(this.page, this.rows);
  }

  async openAddUser(): Promise<void> {
    await this.addButton.click();
  }

  async rowCount(): Promise<number> {
    return this.rows.count();
  }

  /** Text of one cell (0-based) of one row (0-based). Table columns:
   * 0 checkbox, 1 Username, 2 User Role, 3 Employee Name, 4 Status. */
  async rowCell(rowIndex: number, cellIndex: number): Promise<string> {
    const cell = this.rows.nth(rowIndex).locator('.oxd-table-cell').nth(cellIndex);
    return (await cell.textContent())?.trim() ?? '';
  }

  /** Username cell (column 1) of every visible row. Settles the table
   * first so a slow re-fetch can never leak stale rows into the read. */
  async rowUsernames(): Promise<string[]> {
    await waitForTableSettled(this.page, this.rows);
    const count = await this.rowCount();
    const names: string[] = [];
    for (let i = 0; i < count; i++) names.push(await this.rowCell(i, 1));
    return names;
  }

  /** Role cell (column 2) of every visible row. */
  async rowRoles(): Promise<string[]> {
    await waitForTableSettled(this.page, this.rows);
    const count = await this.rowCount();
    const roles: string[] = [];
    for (let i = 0; i < count; i++) roles.push(await this.rowCell(i, 2));
    return roles;
  }

  /** Status cell (column 4) of every visible row. */
  async rowStatuses(): Promise<string[]> {
    await waitForTableSettled(this.page, this.rows);
    const count = await this.rowCount();
    const statuses: string[] = [];
    for (let i = 0; i < count; i++) statuses.push(await this.rowCell(i, 4));
    return statuses;
  }

  async recordCountText(): Promise<string> {
    return (await this.recordCount.first().textContent())?.trim() ?? '';
  }
}
