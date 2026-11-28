import type { Locator, Page } from '@playwright/test';

/**
 * Time module page orchestrator. Locators and navigation/actions only — no
 * assertions. Structure probed live 28 Nov 2026: Employee Timesheets
 * (Employee Name autocomplete + View filter, per-row View buttons),
 * timesheet detail (/time/viewTimesheet/employeeId/<id>), My Timesheet
 * (Edit/Submit), Punch In/Out (/attendance/punchIn, heading 'Attendance',
 * In/Out submit button), Customers, Projects, and Employee Reports
 * (/time/displayEmployeeReportCriteria). No punch or submit is ever
 * performed — Punch In/Out is a load-only check.
 *
 * Probed quirks (28 Nov 2026): the shared demo renames employees without
 * warning ('John Mike Doe' became 'mandaFirstNameTest akhil
 * EmployeeFullTest'), so the timesheet search reads the employee name off
 * the table instead of hardcoding one. The autocomplete hint API is slow
 * under load, so suggestion waits use 60s.
 */
export class TimePage {
  readonly heading: Locator;
  readonly pageTitle: Locator;
  readonly punchHeading: Locator;
  readonly recordCount: Locator;
  readonly tableHeaders: Locator;
  readonly tableRows: Locator;
  readonly employeeNameInput: Locator;
  readonly filterViewButton: Locator;
  readonly detailEditButton: Locator;
  readonly detailHeading: Locator;
  readonly detailDateInput: Locator;
  readonly myTimesheetDateInput: Locator;
  readonly myTimesheetEditButton: Locator;
  readonly myTimesheetSubmitButton: Locator;
  readonly punchDateInput: Locator;
  readonly punchTimeInput: Locator;
  readonly punchDateLabel: Locator;
  readonly punchTimeLabel: Locator;
  readonly punchNoteLabel: Locator;
  readonly punchButton: Locator;
  readonly addButton: Locator;
  readonly customerNameInput: Locator;
  readonly projectInput: Locator;
  readonly projectAdminInput: Locator;
  readonly searchButton: Locator;
  readonly resetButton: Locator;
  readonly reportEmployeeInput: Locator;
  readonly reportProjectInput: Locator;
  readonly reportViewButton: Locator;

  constructor(private readonly page: Page) {
    // Exact-label groups: hasText is a substring match, so group('Project')
    // would also match the 'Project Admin' group. Anchor on the label.
    const group = (label: string) =>
      page.locator('.oxd-input-group', {
        has: page.locator('.oxd-label', { hasText: new RegExp(`^\\s*${escapeRegExp(label)}\\s*$`) }),
      });
    this.heading = page.locator('h6.oxd-text', { hasText: 'Time' }).first();
    this.pageTitle = page.locator('.oxd-topbar-header-title');
    this.punchHeading = page.locator('h6.oxd-text', { hasText: 'Attendance' }).first();
    this.recordCount = page.locator('span.oxd-text', { hasText: /Records Found|No Records Found/ });
    this.tableHeaders = page.locator('.oxd-table-header-cell');
    this.tableRows = page.locator('.oxd-table-body .oxd-table-row');
    this.employeeNameInput = page.locator('input[placeholder="Type for hints..."]').first();
    // Scope the filter View to its form: the per-row View buttons share
    // the name 'View' (type=button), while the filter action is the
    // form's submit button — DOM-order .first() can land on a row when
    // the form re-renders.
    const timesheetSearchForm = page.locator('form.oxd-form', {
      has: page.locator('input[placeholder="Type for hints..."]'),
    });
    this.filterViewButton = timesheetSearchForm.locator('button[type="submit"]', { hasText: 'View' });
    this.detailEditButton = page.getByRole('button', { name: 'Edit', exact: true });
    this.detailHeading = page.locator('h6.oxd-text', { hasText: 'Timesheet for' });
    this.detailDateInput = page.locator('input[placeholder="yyyy-dd-mm"]').first();
    this.myTimesheetDateInput = page.locator('input[placeholder="yyyy-dd-mm"]').first();
    this.myTimesheetEditButton = page.getByRole('button', { name: 'Edit', exact: true });
    this.myTimesheetSubmitButton = page.getByRole('button', { name: 'Submit', exact: true });
    this.punchDateInput = group('Date').locator('input');
    this.punchTimeInput = group('Time').locator('input');
    this.punchDateLabel = page.locator('.oxd-label', { hasText: 'Date' }).first();
    this.punchTimeLabel = page.locator('.oxd-label', { hasText: 'Time' }).first();
    this.punchNoteLabel = page.locator('.oxd-label', { hasText: 'Note' }).first();
    this.punchButton = page.locator('button[type="submit"]');
    // getByRole('button', { name: 'Add' }) finds nothing on this page
    // (probed live) even though the button exists — match by text.
    this.addButton = page.locator('button', { hasText: 'Add' });
    this.customerNameInput = group('Customer Name').locator('input');
    this.projectInput = group('Project').locator('input');
    this.projectAdminInput = group('Project Admin').locator('input');
    this.searchButton = page.locator('button[type="submit"]', { hasText: 'Search' });
    this.resetButton = page.locator('button[type="reset"]', { hasText: 'Reset' });
    this.reportEmployeeInput = group('Employee Name').locator('input');
    this.reportProjectInput = group('Project Name').locator('input');
    this.reportViewButton = page.getByRole('button', { name: 'View', exact: true });
  }

  // The config's 15s navigation timeout is too tight for the shared demo
  // under load (dashboard goto alone took ~9s); each module goto gets 60s
  // and then waits for its key content, since the Vue shell mounts ~10s
  // after the load event.
  async openTimesheets(): Promise<void> {
    await this.page.goto('/web/index.php/time/viewEmployeeTimesheet', { timeout: 60000 });
    await this.recordCount.first().waitFor({ state: 'visible', timeout: 60000 });
    await this.tableRows.first().waitFor({ state: 'visible', timeout: 60000 });
  }

  async openMyTimesheet(): Promise<void> {
    await this.page.goto('/web/index.php/time/viewMyTimesheet', { timeout: 60000 });
    await this.myTimesheetDateInput.waitFor({ state: 'visible', timeout: 60000 });
  }

  async openPunchInOut(): Promise<void> {
    await this.page.goto('/web/index.php/attendance/punchIn', { timeout: 60000 });
    await this.punchHeading.waitFor({ state: 'visible', timeout: 60000 });
  }

  async openCustomers(): Promise<void> {
    await this.page.goto('/web/index.php/time/viewCustomers', { timeout: 60000 });
    await this.recordCount.first().waitFor({ state: 'visible', timeout: 60000 });
    await this.tableRows.first().waitFor({ state: 'visible', timeout: 60000 });
  }

  async openProjects(): Promise<void> {
    await this.page.goto('/web/index.php/time/viewProjects', { timeout: 60000 });
    await this.recordCount.first().waitFor({ state: 'visible', timeout: 60000 });
    await this.tableRows.first().waitFor({ state: 'visible', timeout: 60000 });
  }

  async openEmployeeReports(): Promise<void> {
    await this.page.goto('/web/index.php/time/displayEmployeeReportCriteria', { timeout: 60000 });
    await this.reportEmployeeInput.waitFor({ state: 'visible', timeout: 60000 });
  }

  /** One table header cell by its text, e.g. headerCell('Status'). */
  headerCell(name: string): Locator {
    return this.page.locator('.oxd-table-header-cell', { hasText: name }).first();
  }

  /** Employee name shown in the first timesheet row. */
  async firstRowEmployeeName(): Promise<string> {
    const cell = this.tableRows.first().locator('.oxd-table-cell').first();
    return (await cell.textContent())?.trim() ?? '';
  }

  /**
   * Pick an employee from the autocomplete by full name and return the
   * option text exactly as the app renders it. Types the first name
   * token (the hint API matches substrings) and waits up to 60s for the
   * suggestion — the shared demo's hint lookup is slow under load.
   * The match uses the first and last name tokens only: the table shows
   * first+middle+last while the hint option may render it with
   * different spacing, so an exact full-name match is unreliable.
   */
  async pickEmployee(fullName: string): Promise<string> {
    const tokens = fullName.split(/\s+/).filter(Boolean);
    const query = tokens[0];
    await this.employeeNameInput.fill(query);
    const pattern =
      tokens.length > 1
        ? new RegExp(`^\\s*${escapeRegExp(tokens[0])}\\s+.*${escapeRegExp(tokens[tokens.length - 1])}\\s*$`)
        : new RegExp(`^\\s*${escapeRegExp(tokens[0])}\\s*$`);
    const suggestion = this.page.locator('.oxd-autocomplete-option', { hasText: pattern }).first();
    await suggestion.waitFor({ state: 'visible', timeout: 60000 });
    const picked = (await suggestion.textContent())?.trim() ?? '';
    await suggestion.click();
    return picked;
  }

  /**
   * Search Employee Timesheets by employee name; returns the picked name.
   * Probed 28 Nov 2026: the filter View does NOT filter the list — it
   * opens that employee's current-week timesheet detail page, so this
   * waits for the detail URL instead of a record count.
   */
  async searchTimesheetsByEmployee(fullName: string): Promise<string> {
    const picked = await this.pickEmployee(fullName);
    await this.filterViewButton.click();
    await this.page.waitForURL(/time\/viewTimesheet\/employeeId\/\d+/, { timeout: 60000 });
    return picked;
  }

  /** Open the detail view of the first timesheet row. */
  async viewFirstTimesheet(): Promise<void> {
    await this.tableRows.first().getByRole('button', { name: 'View', exact: true }).click();
  }

  async recordCountText(): Promise<string> {
    return (await this.recordCount.first().textContent())?.trim() ?? '';
  }
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
