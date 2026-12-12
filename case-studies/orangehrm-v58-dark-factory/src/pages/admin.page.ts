import type { Locator, Page } from '@playwright/test';
import { DataTable } from '@components/data-table.component';
import { SelectDropdown } from '@components/select-dropdown.component';
import { TopMenu } from '@components/top-menu.component';

export class AdminPage {
  readonly table: DataTable;
  private readonly dropdown: SelectDropdown;
  private readonly topMenu: TopMenu;

  constructor(private readonly page: Page) {
    this.table = new DataTable(page);
    this.dropdown = new SelectDropdown(page);
    this.topMenu = new TopMenu(page);
  }

  async gotoUsers(): Promise<void> {
    await this.page.goto('/web/index.php/admin/viewSystemUsers');
    await this.table.waitSettled();
  }

  async searchByUsername(username: string): Promise<void> {
    const group = this.page.locator('.oxd-input-group', { hasText: 'Username' }).first();
    await group.locator('input').fill(username);
    await this.table.clickSearch();
  }

  async filterByRole(role?: string): Promise<string | null> {
    const picked = await this.dropdown.select('User Role', role);
    if (picked) await this.table.clickSearch();
    return picked;
  }

  async filterByStatus(status?: string): Promise<string | null> {
    const picked = await this.dropdown.select('Status', status);
    if (picked) await this.table.clickSearch();
    return picked;
  }

  async resetFilters(): Promise<void> {
    await this.table.clickReset();
  }


  async openAddUser(): Promise<void> {
    await this.page.getByRole('button', { name: 'Add' }).click();
    await this.page.locator('h6.oxd-text', { hasText: 'Add User' }).waitFor({ state: 'visible', timeout: 20_000 });
  }

  async addUserFieldLabels(): Promise<string[]> {
    const labels = this.page.locator('.oxd-input-group label');
    await labels.first().waitFor({ state: 'visible', timeout: 15_000 });
    return (await labels.allTextContents()).map((t) => t.trim()).filter(Boolean);
  }

  /** Empty submit: returns the validation messages shown. */
  async attemptEmptyAddUser(): Promise<string[]> {
    await this.page.getByRole('button', { name: 'Save' }).click();
    const msgs = this.page.locator('.oxd-input-field-error-message');
    await msgs.first().waitFor({ state: 'visible', timeout: 15_000 });
    return (await msgs.allTextContents()).map((t) => t.trim()).filter(Boolean);
  }

  private async lookupHeading(): Promise<string> {
    const h = this.page.locator('h6.orangehrm-main-title, h5.oxd-table-filter-title').first();
    await h.waitFor({ state: 'visible', timeout: 20_000 });
    return (await h.textContent())?.trim() ?? '';
  }

  async openJobTitles(): Promise<string> {
    await this.topMenu.openDropdownItem('Job', 'Job Titles');
    await this.table.waitSettled();
    return this.lookupHeading();
  }

  async openLocations(): Promise<string> {
    await this.topMenu.openDropdownItem('Organization', 'Locations');
    await this.table.waitSettled();
    return this.lookupHeading();
  }

  async openSkills(): Promise<string> {
    await this.topMenu.openDropdownItem('Qualifications', 'Skills');
    await this.table.waitSettled();
    return this.lookupHeading();
  }

  async openNationalities(): Promise<string> {
    await this.topMenu.openTab('Nationalities');
    await this.table.waitSettled();
    return this.lookupHeading();
  }

  async gotoNationalities(): Promise<void> {
    await this.page.goto('/web/index.php/admin/nationality');
    await this.table.waitSettled();
  }

  /** Clicks pager page `n`; returns false when the pager has no such page. */
  async goToTablePage(n: number): Promise<boolean> {
    const btn: Locator = this.page.getByRole('button', { name: String(n), exact: true }).first();
    if ((await btn.count()) === 0) return false;
    await btn.click();
    await this.table.waitSettled();
    return true;
  }
}
