import type { Locator, Page } from '@playwright/test';
import type { CandidateData } from '@data/candidate.builder';
import { SelectDropdown } from '@components/select-dropdown.component';
import { waitForTableSettled } from '@shared/ui/table-settle';

/**
 * Recruitment page orchestrator (Candidates list, Add Candidate form,
 * candidate details, Vacancies list). Locators and actions only — no assertions.
 *
 * Probed 5 Dec 2026: the Vacancy dropdown's options flip with the demo
 * dataset (only "No Records Found" at ~10:00, seven real vacancies at
 * ~10:15), the Status dropdown offers only "No Records Found" while 60
 * candidates exist, and Hiring Manager offers a couple of names. Filter
 * tests therefore read the live options first (dropdownOptions) and skip
 * cleanly when none are usable — see the specs.
 */
export class RecruitmentPage {
  readonly heading: Locator;
  readonly recordCount: Locator;
  readonly tableHeaders: Locator;
  readonly dataRows: Locator;
  readonly noRecordsFound: Locator;
  readonly searchButton: Locator;
  readonly resetButton: Locator;
  readonly addButton: Locator;
  readonly addCandidateHeading: Locator;
  readonly firstNameInput: Locator;
  readonly lastNameInput: Locator;
  readonly emailInput: Locator;
  readonly keywordsInput: Locator;
  readonly saveButton: Locator;
  readonly cancelButton: Locator;
  readonly validationMessages: Locator;
  readonly candidateProfileHeading: Locator;
  readonly applicationStageHeading: Locator;
  readonly vacanciesFilterTitle: Locator;
  private readonly dropdowns: SelectDropdown;

  constructor(private readonly page: Page) {
    this.dropdowns = new SelectDropdown(page);
    this.heading = page.locator('h6.oxd-text', { hasText: 'Recruitment' });
    // "(N) Records Found" / "(1) Record Found" line under the list table.
    this.recordCount = page.locator('.orangehrm-horizontal-padding .oxd-text');
    this.tableHeaders = page.locator('.oxd-table-header-cell');
    // Includes the header row at index 0; first data row is index 1.
    this.dataRows = page.locator('.oxd-table-row');
    this.noRecordsFound = page.locator('span.oxd-text', { hasText: 'No Records Found' });
    this.searchButton = page.locator('button.oxd-button', { hasText: 'Search' });
    this.resetButton = page.locator('button.oxd-button', { hasText: 'Reset' });
    this.addButton = page.locator('button.oxd-button', { hasText: 'Add' });
    this.addCandidateHeading = page.locator('h6.oxd-text', { hasText: 'Add Candidate' });
    this.firstNameInput = page.locator('input[name="firstName"]');
    this.lastNameInput = page.locator('input[name="lastName"]');
    // Email lives in the form group labelled "Email".
    this.emailInput = page.locator('.oxd-input-group', { hasText: 'Email' }).locator('input.oxd-input');
    this.keywordsInput = page.locator('input[placeholder="Enter comma seperated words..."]');
    this.saveButton = page.locator('button.oxd-button', { hasText: 'Save' });
    this.cancelButton = page.locator('button.oxd-button', { hasText: 'Cancel' });
    this.validationMessages = page.locator('.oxd-input-field-error-message');
    this.candidateProfileHeading = page.locator('h6.oxd-text', { hasText: 'Candidate Profile' });
    this.applicationStageHeading = page.locator('h6.oxd-text', { hasText: 'Application Stage' });
    this.vacanciesFilterTitle = page.locator('.oxd-table-filter-title', { hasText: 'Vacancies' });
  }

  async open(): Promise<void> {
    await this.page.goto('/web/index.php/recruitment/viewCandidates');
  }

  async openVacancies(): Promise<void> {
    await this.page.goto('/web/index.php/recruitment/viewJobVacancy');
  }

  /** Candidate Name is an autocomplete: type the first name, pick the option, search. */
  async searchByCandidateName(candidateName: string): Promise<void> {
    const firstToken = candidateName.split(/\s+/)[0];
    const input = this.page.locator('.oxd-table-filter input[placeholder="Type for hints..."]');
    await input.fill(firstToken);
    await this.page.locator('.oxd-autocomplete-option', { hasText: firstToken }).first().click();
    await this.clickSearch();
    await this.waitForListSettled();
  }

  async filterByStatus(status: string): Promise<void> {
    await this.dropdowns.select('Status', status);
    await this.clickSearch();
    await this.waitForListSettled();
  }

  async filterByVacancy(vacancy: string): Promise<void> {
    await this.dropdowns.select('Vacancy', vacancy);
    await this.clickSearch();
    await this.waitForListSettled();
  }

  /** Vacancy cell (column 1) of every data row (row 0 is the header). */
  async rowVacancies(): Promise<string[]> {
    const count = await this.dataRows.count();
    const vacancies: string[] = [];
    for (let i = 1; i < count; i++) {
      vacancies.push((await this.dataRows.nth(i).locator('.oxd-table-cell').nth(1).innerText()).trim());
    }
    return vacancies;
  }

  /** Status cell (column 5) of every data row (row 0 is the header). */
  async rowStatuses(): Promise<string[]> {
    const count = await this.dataRows.count();
    const statuses: string[] = [];
    for (let i = 1; i < count; i++) {
      statuses.push((await this.dataRows.nth(i).locator('.oxd-table-cell').nth(5).innerText()).trim());
    }
    return statuses;
  }

  /** Hiring Manager cell (column 3) of every data row (row 0 is the header). */
  async rowHiringManagers(): Promise<string[]> {
    const count = await this.dataRows.count();
    const managers: string[] = [];
    for (let i = 1; i < count; i++) {
      managers.push((await this.dataRows.nth(i).locator('.oxd-table-cell').nth(3).innerText()).trim());
    }
    return managers;
  }

  async filterByHiringManager(manager: string): Promise<void> {
    await this.dropdowns.select('Hiring Manager', manager);
    await this.clickSearch();
    await this.waitForListSettled();
  }

  /** Wait until the candidate list has finished re-rendering after a
   * search/filter: the record-count text updates before the rows do, so
   * a raw row read right after the count can see a stale empty table. */
  async waitForListSettled(): Promise<void> {
    await waitForTableSettled(this.page, this.dataRows, { emptyState: this.noRecordsFound });
  }

  async dropdownOptions(groupLabel: string): Promise<string[]> {
    return this.dropdowns.options(groupLabel);
  }

  async clickSearch(): Promise<void> {
    await this.searchButton.click();
  }

  async clickAdd(): Promise<void> {
    await this.addButton.click();
  }

  async clickSave(): Promise<void> {
    await this.saveButton.click();
  }

  /** Full name of the first listed candidate (cells: checkbox, vacancy, candidate, ...). */
  async firstCandidateName(): Promise<string> {
    return (await this.dataRows.nth(1).locator('.oxd-table-cell').nth(2).innerText()).trim();
  }

  /** Status text of the first listed candidate (cell index 5). */
  async firstRowStatus(): Promise<string> {
    return (await this.dataRows.nth(1).locator('.oxd-table-cell').nth(5).innerText()).trim();
  }

  /** Hiring Manager text of the first listed candidate (cell index 3). */
  async firstRowHiringManager(): Promise<string> {
    return (await this.dataRows.nth(1).locator('.oxd-table-cell').nth(3).innerText()).trim();
  }

  /** Numeric value of the "(N) Records Found" line; 0 when the list is empty. */
  async recordCountValue(): Promise<number> {
    const text = (await this.recordCount.first().textContent()) ?? '';
    const match = text.match(/(\d+)/);
    return match ? Number(match[1]) : 0;
  }

  /** First icon button in the Actions cell is View (eye); opens the details page. */
  async viewFirstCandidate(): Promise<void> {
    await this.dataRows.nth(1).locator('button.oxd-icon-button').first().click();
  }

  async fillCandidate(candidate: CandidateData): Promise<void> {
    await this.firstNameInput.fill(candidate.firstName);
    await this.lastNameInput.fill(candidate.lastName);
    await this.emailInput.fill(candidate.email);
    await this.keywordsInput.fill(candidate.keywords);
  }

  formLabel(label: string): Locator {
    return this.page.locator('.oxd-input-group__label-wrapper label', { hasText: label });
  }
}
