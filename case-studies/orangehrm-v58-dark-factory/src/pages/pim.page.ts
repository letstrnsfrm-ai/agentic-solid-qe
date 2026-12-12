import type { Page } from '@playwright/test';
import { DataTable } from '@components/data-table.component';
import { SelectDropdown } from '@components/select-dropdown.component';
import { EmployeeSearch } from '@components/employee-search.component';
import { TopMenu } from '@components/top-menu.component';

export class PimPage {
  readonly table: DataTable;
  readonly employeeSearch: EmployeeSearch;
  private readonly dropdown: SelectDropdown;
  private readonly topMenu: TopMenu;

  constructor(private readonly page: Page) {
    this.table = new DataTable(page);
    this.employeeSearch = new EmployeeSearch(page);
    this.dropdown = new SelectDropdown(page);
    this.topMenu = new TopMenu(page);
  }

  async gotoList(): Promise<void> {
    await this.page.goto('/web/index.php/pim/viewEmployeeList');
    await this.table.waitSettled();
  }

  async searchByName(name: string): Promise<string | null> {
    const picked = await this.employeeSearch.pickEmployee(name);
    if (picked) await this.table.clickSearch();
    return picked;
  }

  async searchByEmployeeId(id: string): Promise<void> {
    const group = this.page.locator('.oxd-input-group', { hasText: 'Employee Id' }).first();
    await group.locator('input').fill(id);
    await this.table.clickSearch();
  }

  async filterByEmploymentStatus(status?: string): Promise<string | null> {
    const picked = await this.dropdown.select('Employment Status', status);
    if (picked) await this.table.clickSearch();
    return picked;
  }

  async filterByJobTitle(title?: string): Promise<string | null> {
    const picked = await this.dropdown.select('Job Title', title);
    if (picked) await this.table.clickSearch();
    return picked;
  }

  async supervisorSuggestions(name: string): Promise<string[]> {
    return new EmployeeSearch(this.page, 'Supervisor Name').suggestionsFor(name);
  }

  async goToTablePage(n: number): Promise<boolean> {
    const btn = this.page.getByRole('button', { name: String(n), exact: true }).first();
    if ((await btn.count()) === 0) return false;
    await btn.click();
    await this.table.waitSettled();
    return true;
  }

  async openAddEmployee(): Promise<void> {
    await this.page.getByRole('button', { name: 'Add' }).click();
    await this.page.locator('input[name="firstName"]').waitFor({ state: 'visible', timeout: 20_000 });
  }

  async openReports(): Promise<string> {
    await this.topMenu.openTab('Reports');
    const h = this.page.locator('h6.orangehrm-main-title, h5.oxd-table-filter-title').first();
    await h.waitFor({ state: 'visible', timeout: 20_000 }).catch(() => undefined);
    return ((await h.textContent().catch(() => '')) ?? '').trim();
  }

  async configurationItems(): Promise<string[]> {
    return this.topMenu.dropdownItems('Configuration');
  }

  currentPath(): string {
    return new URL(this.page.url()).pathname;
  }
}
