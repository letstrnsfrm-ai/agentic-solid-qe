import type { Page } from '@playwright/test';
import { DataTable } from '@components/data-table.component';
import { SelectDropdown } from '@components/select-dropdown.component';
import { EmployeeSearch } from '@components/employee-search.component';

export type ApplyLeaveState = 'no-balance' | 'form';

export class LeavePage {
  readonly table: DataTable;
  private readonly dropdown: SelectDropdown;

  constructor(private readonly page: Page) {
    this.table = new DataTable(page);
    this.dropdown = new SelectDropdown(page);
  }

  async gotoLeaveList(): Promise<void> {
    await this.page.goto('/web/index.php/leave/viewLeaveList');
    await this.table.waitSettled();
  }

  async gotoMyLeave(): Promise<void> {
    await this.page.goto('/web/index.php/leave/viewMyLeaveList');
    await this.table.waitSettled();
  }

  async filterByDateRange(from: string, to: string): Promise<void> {
    const fromGroup = this.page.locator('.oxd-input-group', { hasText: 'From Date' }).first();
    const toGroup = this.page.locator('.oxd-input-group', { hasText: 'To Date' }).first();
    await fromGroup.locator('input').fill(from);
    await toGroup.locator('input').fill(to);
    await this.page.keyboard.press('Escape');
    await this.table.clickSearch();
  }

  async filterByStatus(status?: string): Promise<string | null> {
    const picked = await this.dropdown.select('Show Leave with Status', status);
    if (picked) await this.table.clickSearch();
    return picked;
  }

  async filterByType(type?: string): Promise<string | null> {
    const picked = await this.dropdown.select('Leave Type', type);
    if (picked) await this.table.clickSearch();
    return picked;
  }

  async filterByEmployee(name: string): Promise<string | null> {
    const picked = await new EmployeeSearch(this.page).pickEmployee(name);
    if (picked) await this.table.clickSearch();
    return picked;
  }

  /**
   * Apply Leave flips between the form and "No Leave Types with Leave
   * Balance" depending on the persona's balance (async check) — wait
   * for either definitive state and report which one rendered.
   */
  async gotoApply(): Promise<ApplyLeaveState> {
    await this.page.goto('/web/index.php/leave/applyLeave');
    const noBalance = this.page.getByText('No Leave Types with Leave Balance');
    const form = this.page.locator('.oxd-input-group', { hasText: 'Leave Type' }).first();
    const deadline = Date.now() + 25_000;
    while (Date.now() < deadline) {
      if (await noBalance.isVisible().catch(() => false)) return 'no-balance';
      if (await form.isVisible().catch(() => false)) return 'form';
      await this.page.waitForFunction(
        (ms: number) => new Promise((resolve) => setTimeout(resolve, ms)),
        400,
      );
    }
    throw new Error('Apply Leave reached neither form nor no-balance state');
  }

  async applyFieldLabels(): Promise<string[]> {
    const labels = this.page.locator('.oxd-input-group label');
    await labels.first().waitFor({ state: 'visible', timeout: 15_000 });
    return (await labels.allTextContents()).map((t) => t.trim()).filter(Boolean);
  }

  async attemptEmptyApply(): Promise<string[]> {
    await this.page.getByRole('button', { name: 'Apply' }).click();
    const msgs = this.page.locator('.oxd-input-field-error-message');
    await msgs.first().waitFor({ state: 'visible', timeout: 15_000 });
    return (await msgs.allTextContents()).map((t) => t.trim()).filter(Boolean);
  }

  async gotoAssign(): Promise<string[]> {
    await this.page.goto('/web/index.php/leave/assignLeave');
    const labels = this.page.locator('.oxd-input-group label');
    await labels.first().waitFor({ state: 'visible', timeout: 20_000 });
    return (await labels.allTextContents()).map((t) => t.trim()).filter(Boolean);
  }

  async gotoEntitlements(): Promise<string[]> {
    await this.page.goto('/web/index.php/leave/viewLeaveEntitlements');
    const labels = this.page.locator('.oxd-input-group label');
    await labels.first().waitFor({ state: 'visible', timeout: 20_000 });
    return (await labels.allTextContents()).map((t) => t.trim()).filter(Boolean);
  }

  async searchEntitlements(employeeName: string): Promise<string | null> {
    const picked = await new EmployeeSearch(this.page).pickEmployee(employeeName);
    if (picked) await this.table.clickSearch();
    return picked;
  }
}
