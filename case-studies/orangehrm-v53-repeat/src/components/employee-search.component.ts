import type { Locator, Page } from '@playwright/test';
import type { IdentifiableComponent } from '@contracts/identifiable-component.contract';

/**
 * Employee List search form component. OrangeHRM dropdowns are custom
 * (click the select, then click the option) and name fields are
 * autocompletes (type, pick the suggestion). No assertions here
 * (framework rule: zero expect() in src/).
 */
export class EmployeeSearch implements IdentifiableComponent {
  readonly root: Locator;
  readonly employeeNameInput: Locator;
  readonly employeeIdInput: Locator;
  readonly supervisorNameInput: Locator;
  readonly employmentStatusSelect: Locator;
  readonly jobTitleSelect: Locator;
  readonly subUnitSelect: Locator;
  readonly searchButton: Locator;
  readonly resetButton: Locator;
  readonly autocompleteOptions: Locator;

  constructor(private readonly page: Page) {
    // The filter card contains every search input this component drives
    // (verified live: both autocomplete inputs sit inside it).
    this.root = page.locator('.oxd-table-filter');
    const group = (label: string) => page.locator('.oxd-input-group', { hasText: label });
    this.employeeNameInput = group('Employee Name').locator('input');
    this.employeeIdInput = group('Employee Id').locator('input');
    this.supervisorNameInput = group('Supervisor Name').locator('input');
    this.employmentStatusSelect = group('Employment Status').locator('.oxd-select-text');
    this.jobTitleSelect = group('Job Title').locator('.oxd-select-text');
    this.subUnitSelect = group('Sub Unit').locator('.oxd-select-text');
    this.searchButton = page.locator('button[type="submit"]', { hasText: 'Search' });
    this.resetButton = page.locator('button[type="reset"]', { hasText: 'Reset' });
    this.autocompleteOptions = page.locator('.oxd-autocomplete-option');
  }

  async selectDropdown(select: Locator, option: string): Promise<void> {
    await select.click();
    // The shared demo is slow under concurrent load; give the option list
    // time to render before clicking.
    await this.page.locator('.oxd-select-option', { hasText: option }).first().click({ timeout: 30000 });
  }

  /** Submit the search form (longer budget: the list can be slow to render). */
  async submitSearch(): Promise<void> {
    await this.searchButton.click({ timeout: 30000 });
  }

  async pickAutocompleteSuggestion(text: string): Promise<void> {
    // Suggestions render the full name with a space per name part, so a
    // missing middle name shows as a double space ("Amelia  Brown");
    // match on the words separated by any whitespace.
    const pattern = new RegExp(
      text
        .split(/\s+/)
        .map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
        .join('\\s+'),
    );
    await this.autocompleteOptions.filter({ hasText: pattern }).first().click({ timeout: 30000 });
  }

  /** Type a name, pick the matching suggestion, then search. */
  async searchByName(name: string): Promise<void> {
    await this.employeeNameInput.fill(name);
    await this.pickAutocompleteSuggestion(name);
    await this.submitSearch();
  }

  /** Type a name and search without picking a suggestion (no-match flow). */
  async searchByNameText(name: string): Promise<void> {
    await this.employeeNameInput.fill(name);
    await this.submitSearch();
  }

  async searchById(id: string): Promise<void> {
    await this.employeeIdInput.fill(id);
    await this.submitSearch();
  }

  async searchBySupervisor(name: string): Promise<void> {
    await this.supervisorNameInput.fill(name);
    await this.pickAutocompleteSuggestion(name);
    await this.submitSearch();
  }

  async filterByEmploymentStatus(status: string): Promise<void> {
    await this.selectDropdown(this.employmentStatusSelect, status);
    await this.submitSearch();
  }

  async filterByJobTitle(title: string): Promise<void> {
    await this.selectDropdown(this.jobTitleSelect, title);
    await this.submitSearch();
  }

  async reset(): Promise<void> {
    await this.resetButton.click();
  }
}
