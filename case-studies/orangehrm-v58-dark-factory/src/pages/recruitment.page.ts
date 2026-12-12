import type { Page } from '@playwright/test';
import { DataTable } from '@components/data-table.component';
import { SelectDropdown } from '@components/select-dropdown.component';
import type { CandidateData } from '@data/candidate.builder';

export class RecruitmentPage {
  readonly table: DataTable;
  private readonly dropdown: SelectDropdown;

  constructor(private readonly page: Page) {
    this.table = new DataTable(page);
    this.dropdown = new SelectDropdown(page);
  }

  async gotoCandidates(): Promise<void> {
    await this.page.goto('/web/index.php/recruitment/viewCandidates');
    await this.table.waitSettled();
  }

  async gotoVacancies(): Promise<void> {
    await this.page.goto('/web/index.php/recruitment/viewJobVacancy');
    await this.table.waitSettled();
  }

  async searchByCandidateName(name: string): Promise<void> {
    const group = this.page.locator('.oxd-input-group', { hasText: 'Candidate Name' }).first();
    const input = group.locator('input').first();
    await input.click();
    await input.fill(name);
    const { waitForAutocompleteSettled } = await import('@shared/ui/autocomplete');
    const options = await waitForAutocompleteSettled(this.page);
    const texts = (await options.allTextContents()).map((t) => t.trim());
    const real = texts.find((t) => t && !/No Records Found/i.test(t));
    if (real) await options.filter({ hasText: real }).first().click();
    await this.table.clickSearch();
  }

  async filterByVacancy(vacancy?: string): Promise<string | null> {
    const picked = await this.dropdown.select('Vacancy', vacancy);
    if (picked) await this.table.clickSearch();
    return picked;
  }

  async filterByStatus(status?: string): Promise<string | null> {
    const picked = await this.dropdown.select('Status', status);
    if (picked) await this.table.clickSearch();
    return picked;
  }

  async filterByHiringManager(manager?: string): Promise<string | null> {
    const picked = await this.dropdown.select('Hiring Manager', manager);
    if (picked) await this.table.clickSearch();
    return picked;
  }

  async vacancyOptions(): Promise<string[]> {
    return this.dropdown.options('Vacancy');
  }

  async openAddCandidate(): Promise<void> {
    await this.page.getByRole('button', { name: 'Add' }).click();
    await this.page.locator('input[name="firstName"]').waitFor({ state: 'visible', timeout: 20_000 });
  }

  async addCandidateFieldLabels(): Promise<string[]> {
    const labels = this.page.locator('.oxd-input-group label');
    await labels.first().waitFor({ state: 'visible', timeout: 15_000 });
    return (await labels.allTextContents()).map((t) => t.trim()).filter(Boolean);
  }

  async attemptEmptyAddCandidate(): Promise<string[]> {
    await this.page.getByRole('button', { name: 'Save' }).click();
    const msgs = this.page.locator('.oxd-input-field-error-message');
    await msgs.first().waitFor({ state: 'visible', timeout: 15_000 });
    return (await msgs.allTextContents()).map((t) => t.trim()).filter(Boolean);
  }

  async createCandidate(data: CandidateData): Promise<void> {
    await this.page.locator('input[name="firstName"]').fill(data.firstName);
    await this.page.locator('input[name="middleName"]').fill(data.middleName);
    await this.page.locator('input[name="lastName"]').fill(data.lastName);
    const emailGroup = this.page.locator('.oxd-input-group', { hasText: 'Email' }).first();
    await emailGroup.locator('input').first().fill(data.email);
    await this.page.getByRole('button', { name: 'Save' }).click();
    await this.page.waitForURL(/addCandidate\/\d+|viewCandidates/, { timeout: 30_000 });
  }

  /** Opens the first candidate's details via the row eye action; false when empty. */
  async viewFirstCandidate(): Promise<boolean> {
    await this.table.waitSettled();
    const eye = this.table.rows.first().locator('button:has(.bi-eye-fill), .bi-eye-fill').first();
    if ((await eye.count()) === 0) return false;
    await eye.click();
    await this.page.waitForURL(/addCandidate\/\d+/, { timeout: 20_000 });
    return true;
  }

  async candidateNameValue(): Promise<string> {
    const input = this.page.locator('input[name="firstName"]');
    await input.waitFor({ state: 'visible', timeout: 20_000 });
    return input.inputValue();
  }

  currentPath(): string {
    return new URL(this.page.url()).pathname;
  }
}
