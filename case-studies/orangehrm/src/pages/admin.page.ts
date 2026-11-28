import type { Locator, Page } from '@playwright/test';
import { AdminTopNav } from '@components/admin-top-nav.component';
import { SystemUsers } from '@components/system-users.component';
import { waitForTableSettled } from '@shared/ui/table-settle';

/**
 * Admin module page orchestrator. Locators and navigation only — no
 * assertions. Headings probed live 28 Nov 2026: module heading is h6
 * 'Admin'; 'System Users' / 'Locations' are h5; 'Add User', 'Job Titles',
 * 'Skills', 'Nationalities' are h6 breadcrumbs.
 */
export class AdminPage {
  readonly heading: Locator;
  readonly systemUsersHeading: Locator;
  readonly addUserHeading: Locator;
  readonly addUserFormLabels: Locator;
  readonly addUserSaveButton: Locator;
  readonly addUserCancelButton: Locator;
  readonly validationMessages: Locator;
  readonly jobTitlesHeading: Locator;
  readonly locationsHeading: Locator;
  readonly skillsHeading: Locator;
  readonly nationalitiesHeading: Locator;
  readonly recordCount: Locator;
  readonly lookupRows: Locator;
  readonly firstLookupRow: Locator;
  readonly topNav: AdminTopNav;
  readonly systemUsers: SystemUsers;

  constructor(private readonly page: Page) {
    this.heading = page.locator('h6.oxd-text', { hasText: 'Admin' }).first();
    this.systemUsersHeading = page.locator('h5.oxd-text', { hasText: 'System Users' });
    this.addUserHeading = page.locator('h6.oxd-text', { hasText: 'Add User' });
    this.addUserFormLabels = page.locator('.oxd-form .oxd-label');
    this.addUserSaveButton = page.locator('.oxd-form button[type="submit"]');
    this.addUserCancelButton = page.getByRole('button', { name: 'Cancel' });
    this.validationMessages = page.locator('.oxd-input-field-error-message');
    this.jobTitlesHeading = page.locator('h6.oxd-text', { hasText: 'Job Titles' });
    this.locationsHeading = page.locator('h5.oxd-text', { hasText: 'Locations' });
    this.skillsHeading = page.locator('h6.oxd-text', { hasText: 'Skills' });
    this.nationalitiesHeading = page.locator('h6.oxd-text', { hasText: 'Nationalities' });
    this.recordCount = page.locator('span.oxd-text', { hasText: /Records Found|No Records Found/ });
    this.lookupRows = page.locator('.oxd-table-body .oxd-table-row');
    this.firstLookupRow = this.lookupRows.first();
    this.topNav = new AdminTopNav(page);
    this.systemUsers = new SystemUsers(page);
  }

  async open(): Promise<void> {
    await this.page.goto('/web/index.php/admin/viewSystemUsers');
  }

  async openJobTitles(): Promise<void> {
    await this.topNav.openSubPage('Job', 'Job Titles');
  }

  async openLocations(): Promise<void> {
    await this.topNav.openSubPage('Organization', 'Locations');
  }

  async openSkills(): Promise<void> {
    await this.topNav.openSubPage('Qualifications', 'Skills');
  }

  async openNationalities(): Promise<void> {
    await this.topNav.openTab('Nationalities');
  }

  /** Submit the Add User form empty to trigger validation. */
  async submitAddUserEmpty(): Promise<void> {
    await this.addUserSaveButton.click();
  }

  /** Pagination page item, e.g. goToPage('2'). Items are li elements with
   * class .oxd-pagination-page-item--page (probed live: Nationalities has
   * 4 pages, 50 rows each). */
  async goToPage(pageNumber: string): Promise<void> {
    await this.page.locator('.oxd-pagination-page-item--page', { hasText: pageNumber }).first().click();
    await waitForTableSettled(this.page);
  }

  async firstLookupRowText(): Promise<string> {
    return (await this.firstLookupRow.textContent())?.trim() ?? '';
  }

  async selectedPageNumber(): Promise<string> {
    const selected = this.page.locator('.oxd-pagination-page-item--page-selected');
    return (await selected.first().textContent())?.trim() ?? '';
  }
}
