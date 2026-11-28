import type { Locator, Page } from '@playwright/test';
import { Dropdown } from '@components/dropdown.component';

/**
 * Directory page orchestrator. Locators and navigation/actions only — no
 * assertions. The search form holds, in order, the Job Title and Location
 * dropdowns. Result cards are `.oxd-sheet.orangehrm-directory-card` with a
 * header (name), subtitle (job title) and body (sub unit + location).
 */
export class DirectoryPage {
  readonly heading: Locator;
  readonly employeeInput: Locator;
  readonly searchButton: Locator;
  readonly resetButton: Locator;
  readonly recordCount: Locator;
  readonly cards: Locator;
  private readonly dropdown: Dropdown;
  private readonly searchForm: Locator;

  constructor(private readonly page: Page) {
    this.dropdown = new Dropdown(page);
    this.heading = page.locator('h6.oxd-text', { hasText: 'Directory' });
    this.employeeInput = page.locator('input[placeholder="Type for hints..."]');
    this.searchForm = page.locator('form', { has: this.employeeInput });
    this.searchButton = this.searchForm.locator('button[type="submit"]', { hasText: 'Search' });
    // Reset is type="reset" on this form (probed live), so match by text, not type.
    this.resetButton = this.searchForm.locator('button', { hasText: 'Reset' });
    this.recordCount = page.getByText(/\(\d+\) Records? Found/);
    this.cards = page.locator('.oxd-sheet.orangehrm-directory-card');
  }

  async open(): Promise<void> {
    await this.page.goto('/web/index.php/directory/viewDirectory');
  }

  /** The Job Title / Location dropdowns in the search form, in page order. */
  private searchDropdown(index: number): Locator {
    return this.searchForm.locator('.oxd-select-text').nth(index);
  }

  async searchByEmployee(query: string, option: string): Promise<void> {
    await this.dropdown.selectAutocomplete(this.employeeInput, query, option);
  }

  async selectJobTitle(option: string): Promise<void> {
    await this.dropdown.select(this.searchDropdown(0), option);
  }

  async selectLocation(option: string): Promise<void> {
    await this.dropdown.select(this.searchDropdown(1), option);
  }

  async search(): Promise<void> {
    await this.searchButton.click();
  }

  async reset(): Promise<void> {
    await this.resetButton.click();
  }

  async employeeFilterValue(): Promise<string> {
    return this.employeeInput.inputValue();
  }

  async recordCountText(): Promise<string> {
    return (await this.recordCount.first().textContent())?.trim() ?? '';
  }

  /** The result card for one employee, matched on its header name. */
  card(name: string): Locator {
    return this.cards.filter({ has: this.page.locator('.orangehrm-directory-card-header', { hasText: name }) });
  }

  cardSubtitle(card: Locator): Locator {
    return card.locator('.orangehrm-directory-card-subtitle');
  }

  cardBody(card: Locator): Locator {
    return card.locator('.orangehrm-directory-card-body');
  }
}
