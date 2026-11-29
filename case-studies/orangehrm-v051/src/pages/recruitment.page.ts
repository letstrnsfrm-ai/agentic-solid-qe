import type { Locator, Page } from '@playwright/test';
import { TopbarComponent } from '@components/topbar.component';

/**
 * OrangeHRM Recruitment Module Page Object (SRP: <= 250 lines, zero expect()).
 */
export class RecruitmentPage {
  readonly topbar: TopbarComponent;
  readonly filterHeading: Locator;
  readonly mainTitle: Locator;
  readonly candidatesTab: Locator;
  readonly vacanciesTab: Locator;
  readonly addButton: Locator;
  readonly searchButton: Locator;
  readonly resetButton: Locator;
  readonly saveButton: Locator;
  readonly fieldErrors: Locator;
  readonly keywordsInput: Locator;
  readonly tableBody: Locator;

  constructor(private readonly page: Page) {
    this.topbar = new TopbarComponent(page);
    this.filterHeading = page.locator('.oxd-table-filter-header-title h5').first();
    this.mainTitle = page.locator('h6.orangehrm-main-title').first();
    this.candidatesTab = page.getByRole('link', { name: 'Candidates', exact: true });
    this.vacanciesTab = page.getByRole('link', { name: 'Vacancies', exact: true });
    this.addButton = page.getByRole('button', { name: /Add/i });
    this.searchButton = page.getByRole('button', { name: 'Search', exact: true });
    this.resetButton = page.getByRole('button', { name: 'Reset', exact: true });
    this.saveButton = page.getByRole('button', { name: 'Save', exact: true });
    this.fieldErrors = page.locator('.oxd-input-field-error-message');
    this.keywordsInput = page.getByPlaceholder('Enter comma seperated words...');
    this.tableBody = page.locator('.oxd-table-body');
  }

  async openCandidates(): Promise<void> {
    await this.page.goto('/web/index.php/recruitment/viewCandidates');
  }

  async openVacancies(): Promise<void> {
    await this.page.goto('/web/index.php/recruitment/viewJobVacancy');
  }

  async openAddCandidate(): Promise<void> {
    await this.page.goto('/web/index.php/recruitment/addCandidate');
  }

  async openAddVacancy(): Promise<void> {
    await this.page.goto('/web/index.php/recruitment/addJobVacancy');
  }
}
