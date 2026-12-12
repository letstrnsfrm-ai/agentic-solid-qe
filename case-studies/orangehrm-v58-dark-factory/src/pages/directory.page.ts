import type { Locator, Page } from '@playwright/test';
import { DataTable } from '@components/data-table.component';
import { SelectDropdown } from '@components/select-dropdown.component';
import { EmployeeSearch } from '@components/employee-search.component';

export class DirectoryPage {
  readonly table: DataTable;
  private readonly dropdown: SelectDropdown;
  private readonly cards: Locator;

  constructor(private readonly page: Page) {
    this.table = new DataTable(page);
    this.dropdown = new SelectDropdown(page);
    this.cards = page.locator('.orangehrm-directory-card');
  }

  async goto(): Promise<void> {
    await this.page.goto('/web/index.php/directory/viewDirectory');
    await this.table.waitSettled();
    await this.cards.first().waitFor({ state: 'visible', timeout: 20_000 }).catch(() => undefined);
  }

  async cardTexts(): Promise<string[]> {
    await this.table.waitSettled();
    return (await this.cards.allTextContents()).map((t) => t.replace(/\s+/g, ' ').trim()).filter(Boolean);
  }

  async searchByName(name: string): Promise<string | null> {
    const picked = await new EmployeeSearch(this.page).pickEmployee(name);
    if (picked) await this.table.clickSearch();
    return picked;
  }

  async filterByJobTitle(title?: string): Promise<string | null> {
    const picked = await this.dropdown.select('Job Title', title);
    if (picked) await this.table.clickSearch();
    return picked;
  }

  async filterByLocation(location?: string): Promise<string | null> {
    const picked = await this.dropdown.select('Location', location);
    if (picked) await this.table.clickSearch();
    return picked;
  }

  async resetFilters(): Promise<void> {
    await this.table.clickReset();
    await this.cards.first().waitFor({ state: 'visible', timeout: 20_000 }).catch(() => undefined);
  }
}
