import type { Page } from '@playwright/test';
import { DataTable } from '@components/data-table.component';
import { EmployeeSearch } from '@components/employee-search.component';
import { TopMenu } from '@components/top-menu.component';

export class TimePage {
  readonly table: DataTable;
  private readonly topMenu: TopMenu;

  constructor(private readonly page: Page) {
    this.table = new DataTable(page);
    this.topMenu = new TopMenu(page);
  }

  async gotoTimesheets(): Promise<void> {
    await this.page.goto('/web/index.php/time/viewEmployeeTimesheet');
    await this.table.waitSettled();
  }

  /** Opens the first timesheet's detail; false when the list is empty. */
  async viewFirstTimesheet(): Promise<boolean> {
    await this.table.waitSettled();
    const view = this.table.rows.first().getByRole('button', { name: 'View' });
    if ((await view.count()) === 0) return false;
    await view.click();
    await this.page.waitForURL(/viewTimesheet|timesheet/i, { timeout: 20_000 }).catch(() => undefined);
    return true;
  }

  async searchTimesheetsByEmployee(name: string): Promise<string | null> {
    const picked = await new EmployeeSearch(this.page).pickEmployee(name);
    if (picked) await this.table.clickSearch();
    return picked;
  }

  async firstTimesheetEmployee(): Promise<string> {
    const row = await this.table.firstRowText();
    return row.replace(/\d{4}-\d{2}-\d{2}.*$/, '').trim();
  }

  async gotoMyTimesheet(): Promise<string> {
    await this.page.goto('/web/index.php/time/viewMyTimesheet');
    const body = this.page.locator('body');
    await this.page.getByText('Timesheet Period').first().waitFor({ state: 'visible', timeout: 20_000 });
    return ((await body.innerText()) ?? '').replace(/\s+/g, ' ');
  }

  async gotoPunch(): Promise<string> {
    await this.page.goto('/web/index.php/attendance/punchIn');
    const punch = this.page.getByRole('button', { name: /^(In|Out)$/ }).first();
    const heading = this.page.locator('h6.oxd-text').first();
    await heading.waitFor({ state: 'visible', timeout: 20_000 });
    await punch.waitFor({ state: 'visible', timeout: 20_000 }).catch(() => undefined);
    return ((await this.page.locator('body').innerText()) ?? '').replace(/\s+/g, ' ');
  }

  async gotoCustomers(): Promise<void> {
    await this.page.goto('/web/index.php/time/viewCustomers');
    await this.table.waitSettled();
  }

  async gotoProjects(): Promise<void> {
    await this.page.goto('/web/index.php/time/viewProjects');
    await this.table.waitSettled();
  }

  async gotoProjectReport(): Promise<string> {
    await this.page.goto('/web/index.php/time/viewEmployeeTimesheet');
    await this.table.waitSettled();
    await this.topMenu.openTab('Reports');
    await this.page.getByText('Project Report').first().waitFor({ state: 'visible', timeout: 20_000 });
    return ((await this.page.locator('body').innerText()) ?? '').replace(/\s+/g, ' ');
  }

  currentPath(): string {
    return new URL(this.page.url()).pathname;
  }
}
