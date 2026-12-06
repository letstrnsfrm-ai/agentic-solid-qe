import type { Locator, Page } from '@playwright/test';
import { AdminTopNav } from '@components/admin-top-nav.component';
import { Dropdown } from '@components/dropdown.component';
import { SystemUsers } from '@components/system-users.component';
import { waitForTableSettled } from '@shared/ui/table-settle';

/**
 * Admin module page orchestrator. Locators and navigation only — no
 * assertions. Headings probed live 5 Dec 2026: module heading is h6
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
  private readonly dropdown: Dropdown;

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
    this.recordCount = page.locator('span.oxd-text', { hasText: /Records? Found|No Records Found/ });
    this.lookupRows = page.locator('.oxd-table-body .oxd-table-row');
    this.firstLookupRow = this.lookupRows.first();
    this.topNav = new AdminTopNav(page);
    this.systemUsers = new SystemUsers(page);
    this.dropdown = new Dropdown(page);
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

  /**
   * The Add User form group for one exact field label. Exact-label match:
   * 'Password' must not match the 'Confirm Password' group.
   */
  private addUserGroup(label: string): Locator {
    return this.page.locator('.oxd-form .oxd-input-group', {
      has: this.page.locator('.oxd-label', { hasText: new RegExp(`^\\s*${escapeRegExp(label)}\\s*$`) }),
    });
  }

  /** Validation message under one Add User field, e.g. errorFor('Username'). */
  errorFor(label: string): Locator {
    return this.addUserGroup(label).locator('.oxd-input-field-error-message');
  }

  private addUserRoleDropdown(): Locator {
    return this.addUserGroup('User Role').locator('.oxd-select-text');
  }

  private addUserStatusDropdown(): Locator {
    return this.addUserGroup('Status').locator('.oxd-select-text');
  }

  async selectUserRole(role: string): Promise<void> {
    await this.dropdown.select(this.addUserRoleDropdown(), role);
  }

  async selectStatus(status: string): Promise<void> {
    await this.dropdown.select(this.addUserStatusDropdown(), status);
  }

  /**
   * Option texts offered by one Add User dropdown (Role or Status). Closes
   * the dropdown with an outside click on the page heading: Escape leaves
   * an oxd select in a state where the next click does not reopen it
   * (probed live on the Recruitment filters, 28 Nov 2026).
   */
  async addUserDropdownOptions(which: 'User Role' | 'Status'): Promise<string[]> {
    const select = which === 'User Role' ? this.addUserRoleDropdown() : this.addUserStatusDropdown();
    await select.click();
    await this.page.locator('.oxd-select-option').first().waitFor({ state: 'visible', timeout: 15000 });
    const options = (await this.page.locator('.oxd-select-option').allTextContents()).map((text) => text.trim());
    await this.addUserHeading.click();
    return options;
  }

  /** Employee Name autocomplete input on the Add User form. */
  addUserEmployeeInput(): Locator {
    return this.addUserGroup('Employee Name').locator('input');
  }

  /**
   * Type a first-name query into the Add User Employee Name autocomplete and
   * pick the first suggestion. Returns the picked name, or null when the
   * shared demo offers no suggestion (the caller skips cleanly). The
   * dropdown first shows a "Searching...." placeholder while the hint API
   * responds — clicking it selects nothing and the field goes "Invalid", so
   * only real suggestions are considered.
   */
  async tryPickAddUserEmployee(query: string): Promise<string | null> {
    const input = this.addUserEmployeeInput();
    await input.fill(query);
    const options = this.page.locator('.oxd-autocomplete-option').filter({ hasNotText: 'Searching' });
    try {
      await options.first().waitFor({ state: 'visible', timeout: 15000 });
    } catch {
      return null;
    }
    const picked = (await options.first().textContent())?.trim() ?? '';
    if (!picked) return null;
    await options.first().click();
    try {
      await this.page.waitForFunction(
        ([element, expected]) => (element as HTMLInputElement).value === expected,
        [await input.elementHandle(), picked],
        { timeout: 10000 },
      );
    } catch {
      return null;
    }
    return picked;
  }

  async fillAddUserUsername(username: string): Promise<void> {
    await this.addUserGroup('Username').locator('input').fill(username);
  }

  async fillAddUserPassword(password: string): Promise<void> {
    await this.addUserGroup('Password').locator('input').fill(password);
  }

  async fillAddUserConfirmPassword(password: string): Promise<void> {
    await this.addUserGroup('Confirm Password').locator('input').fill(password);
  }

  /** Pagination page item, e.g. goToPage('2'). Items are li elements with
   * class .oxd-pagination-page-item--page (probed live: Nationalities has
   * 4 pages, 50 rows each). */
  async goToPage(pageNumber: string): Promise<void> {
    await this.page.locator('.oxd-pagination-page-item--page', { hasText: pageNumber }).first().click();
    await waitForTableSettled(this.page, this.lookupRows);
  }

  async firstLookupRowText(): Promise<string> {
    return (await this.firstLookupRow.textContent())?.trim() ?? '';
  }

  async selectedPageNumber(): Promise<string> {
    const selected = this.page.locator('.oxd-pagination-page-item--page-selected');
    return (await selected.first().textContent())?.trim() ?? '';
  }
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
