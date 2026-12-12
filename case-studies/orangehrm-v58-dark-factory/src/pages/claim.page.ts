import type { Page } from '@playwright/test';
import { DataTable } from '@components/data-table.component';
import { TopMenu } from '@components/top-menu.component';

/**
 * Claim landing is viewAssignClaim (Employee Claims). Direct
 * viewMyClaims/viewEmployeeClaims routes return empty bodies on the
 * demo — navigate via landing + top menu only.
 */
export class ClaimPage {
  readonly table: DataTable;
  private readonly topMenu: TopMenu;

  constructor(private readonly page: Page) {
    this.table = new DataTable(page);
    this.topMenu = new TopMenu(page);
  }

  async gotoLanding(): Promise<void> {
    await this.page.goto('/web/index.php/claim/viewAssignClaim');
    await this.table.waitSettled();
  }

  async topMenuTabs(): Promise<string[]> {
    return this.topMenu.tabNames();
  }

  async firstReferenceId(): Promise<string> {
    const row = await this.table.firstRowText();
    return row.match(/\d{10,}/)?.[0] ?? '';
  }

  async searchByReferenceId(referenceId: string): Promise<void> {
    const group = this.page.locator('.oxd-input-group', { hasText: 'Reference Id' }).first();
    await group.locator('input').fill(referenceId);
    await this.table.clickSearch();
  }

  async openAssignClaim(): Promise<string[]> {
    await this.topMenu.openTab('Assign Claim');
    return this.formLabels();
  }

  async openSubmitClaim(): Promise<string[]> {
    await this.topMenu.openTab('Submit Claim');
    return this.formLabels();
  }

  private async formLabels(): Promise<string[]> {
    const labels = this.page.locator('.oxd-input-group label');
    await labels.first().waitFor({ state: 'visible', timeout: 20_000 });
    return (await labels.allTextContents()).map((t) => t.trim()).filter(Boolean);
  }
}
