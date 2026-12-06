import type { Locator, Page } from '@playwright/test';
import { Dropdown } from '@components/dropdown.component';

/**
 * Leave module page orchestrator. Locators and navigation/actions only — no
 * assertions. Structure probed live 5 Dec 2026: the Leave List filter form
 * (From/To Date, Show Leave with Status, Leave Type, Employee Name,
 * Sub Unit), Apply/Assign Leave forms (Leave Type, From/To Date, Comments),
 * My Leave, and Employee Entitlements.
 *
 * Volatility (5 Dec 2026): the Apply Leave form rendered at ~10:00 GMT
 * (Leave Types CAN - Personal / CAN - Vacation, balance 0.00, empty submit
 * 3 Required) and was gone again by ~10:15 ("No Leave Types with Leave
 * Balance"). Apply tests therefore check at runtime whether the form
 * renders (hasApplyForm()) and skip cleanly when it does not.
 *
 * Probed quirks: 'Show Leave with Status' is a MULTI-select whose display
 * text stays '-- Select --' — 'Pending Approval' is pre-selected by
 * default and clicking an option toggles it (tracked by the --selected
 * class). The employee autocomplete hint API is slow under load, so
 * suggestion waits use 60s.
 */
export class LeavePage {
  readonly heading: Locator;
  readonly applyLeaveHeading: Locator;
  readonly assignLeaveHeading: Locator;
  readonly recordCount: Locator;
  readonly tableHeaders: Locator;
  readonly tableRows: Locator;
  readonly fromDateInput: Locator;
  readonly toDateInput: Locator;
  readonly statusSelect: Locator;
  readonly leaveTypeSelect: Locator;
  readonly leavePeriodSelect: Locator;
  readonly employeeNameInput: Locator;
  readonly commentsInput: Locator;
  readonly searchButton: Locator;
  readonly resetButton: Locator;
  readonly applyButton: Locator;
  readonly assignButton: Locator;
  readonly validationMessages: Locator;
  private readonly dropdown: Dropdown;

  constructor(private readonly page: Page) {
    this.dropdown = new Dropdown(page);
    // Exact-label groups: hasText is a substring match, so group('Project')
    // would also match the 'Project Admin' group. Anchor on the label.
    const group = (label: string) =>
      page.locator('.oxd-input-group', {
        has: page.locator('.oxd-label', { hasText: new RegExp(`^\\s*${escapeRegExp(label)}\\s*$`) }),
      });
    this.heading = page.locator('h6.oxd-text', { hasText: 'Leave' }).first();
    this.applyLeaveHeading = page.locator('h6.oxd-text', { hasText: 'Apply Leave' });
    this.assignLeaveHeading = page.locator('h6.oxd-text', { hasText: 'Assign Leave' });
    this.recordCount = page.locator('span.oxd-text', { hasText: /Records? Found|No Records Found/ });
    this.tableHeaders = page.locator('.oxd-table-header-cell');
    this.tableRows = page.locator('.oxd-table-body .oxd-table-row');
    this.fromDateInput = group('From Date').locator('input');
    this.toDateInput = group('To Date').locator('input');
    this.statusSelect = group('Show Leave with Status').locator('.oxd-select-text');
    this.leaveTypeSelect = group('Leave Type').locator('.oxd-select-text');
    this.leavePeriodSelect = group('Leave Period').locator('.oxd-select-text');
    this.employeeNameInput = group('Employee Name').locator('input');
    this.commentsInput = page.locator('textarea').first();
    this.searchButton = page.locator('button[type="submit"]', { hasText: 'Search' });
    this.resetButton = page.locator('button[type="reset"]', { hasText: 'Reset' });
    this.applyButton = page.locator('button[type="submit"]', { hasText: 'Apply' });
    this.assignButton = page.locator('button[type="submit"]', { hasText: 'Assign' });
    this.validationMessages = page.locator('.oxd-input-field-error-message');
  }

  // The config's 15s navigation timeout is too tight for the shared demo
  // under load (dashboard goto alone took ~9s); each module goto gets 60s
  // and then waits for its key content, since the Vue shell mounts ~10s
  // after the load event.
  async openLeaveList(): Promise<void> {
    await this.page.goto('/web/index.php/leave/viewLeaveList', { timeout: 60000 });
    await this.recordCount.first().waitFor({ state: 'visible', timeout: 60000 });
  }

  async openApplyLeave(): Promise<void> {
    await this.page.goto('/web/index.php/leave/applyLeave', { timeout: 60000 });
    await this.applyLeaveHeading.waitFor({ state: 'visible', timeout: 60000 });
  }

  /** Whether the Apply Leave form actually rendered (leave-type select + Apply button). */
  async hasApplyForm(): Promise<boolean> {
    const selectVisible = await this.leaveTypeSelect.isVisible().catch(() => false);
    const buttonVisible = await this.applyButton.isVisible().catch(() => false);
    return selectVisible && buttonVisible;
  }

  /** Leave Type options currently offered on the Apply form (empty when no form renders). */
  async applyLeaveTypeOptions(): Promise<string[]> {
    await this.leaveTypeSelect.click();
    await this.page.locator('.oxd-select-option').first().waitFor({ state: 'visible', timeout: 15000 });
    const options = (await this.page.locator('.oxd-select-option').allTextContents()).map((text) => text.trim());
    await this.page.keyboard.press('Escape');
    return options;
  }

  async openMyLeave(): Promise<void> {
    await this.page.goto('/web/index.php/leave/viewMyLeaveList', { timeout: 60000 });
    await this.recordCount.first().waitFor({ state: 'visible', timeout: 60000 });
  }

  async openEntitlements(): Promise<void> {
    await this.page.goto('/web/index.php/leave/viewLeaveEntitlements', { timeout: 60000 });
    await this.employeeNameInput.waitFor({ state: 'visible', timeout: 60000 });
  }

  async openAssignLeave(): Promise<void> {
    await this.page.goto('/web/index.php/leave/assignLeave', { timeout: 60000 });
    await this.employeeNameInput.waitFor({ state: 'visible', timeout: 60000 });
    await this.assignButton.waitFor({ state: 'visible', timeout: 60000 });
  }

  /** One table header cell by its text, e.g. headerCell('Status'). */
  headerCell(name: string): Locator {
    return this.page.locator('.oxd-table-header-cell', { hasText: name }).first();
  }

  async search(): Promise<void> {
    await this.searchButton.click();
    // The results reload via API after Search; wait for the count to
    // come back so later 5s assertions don't race the reload.
    await this.recordCount.first().waitFor({ state: 'visible', timeout: 60000 });
  }

  /** Filter the Leave List by a date range (typed yyyy-dd-mm). */
  async filterByDateRange(from: string, to: string): Promise<void> {
    await this.fromDateInput.fill(from);
    await this.toDateInput.fill(to);
    await this.search();
  }

  /** Filter the Leave List by leave type, e.g. 'CAN - Vacation'. */
  async filterByLeaveType(type: string): Promise<void> {
    await this.dropdown.select(this.leaveTypeSelect, type);
    await this.search();
  }

  /**
   * Toggle one status in the multi-select status filter (the dropdown
   * closes after the click). 'Pending Approval' is pre-selected by
   * default, so toggling 'Taken' leaves both selected.
   */
  async addStatusFilter(status: string): Promise<void> {
    await this.dropdown.select(this.statusSelect, status);
  }

  /** Whether a status option currently carries the --selected class. */
  async isStatusSelected(status: string): Promise<boolean> {
    await this.statusSelect.click();
    const option = this.page.locator('.oxd-select-option', { hasText: status }).first();
    const selected = (await option.getAttribute('class'))?.includes('--selected') ?? false;
    await this.page.keyboard.press('Escape');
    return selected;
  }

  /** Status text of every visible Leave List row (7th cell). */
  async rowStatusTexts(): Promise<string[]> {
    return this.tableRows.evaluateAll((rows) =>
      rows.map((row) => row.querySelectorAll('.oxd-table-cell')[6]?.textContent?.trim() ?? ''),
    );
  }

  /**
   * Pick an employee from the autocomplete by full name and return the
   * option text exactly as the app renders it. Types the first name
   * token (the hint API matches substrings) and waits up to 60s for the
   * suggestion — the shared demo's hint lookup is slow under load.
   * The match uses the first and last name tokens only: the user menu
   * and table show first+last, but the hint option renders
   * first+middle+last, so an exact full-name match would miss whenever
   * a middle name exists.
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

  /** Filter the Leave List by employee name; returns the picked name. */
  async filterByEmployeeName(fullName: string): Promise<string> {
    const picked = await this.pickEmployee(fullName);
    await this.search();
    return picked;
  }

  /** Search Employee Entitlements by employee name; returns the picked name. */
  async searchEntitlementsByEmployee(fullName: string): Promise<string> {
    const picked = await this.pickEmployee(fullName);
    await this.search();
    return picked;
  }

  /** Submit the Apply Leave form empty to trigger validation (creates nothing). */
  async submitApplyEmpty(): Promise<void> {
    // The form keeps shifting while it loads, so the click gets 60s to
    // reach a stable button instead of the 10s action timeout.
    await this.applyButton.click({ timeout: 60000 });
  }

  /** Submit the Assign Leave form empty to trigger validation (creates nothing). */
  async submitAssignEmpty(): Promise<void> {
    await this.assignButton.click({ timeout: 60000 });
  }

  async selectedLeaveTypeText(): Promise<string> {
    return this.dropdown.selectedText(this.leaveTypeSelect);
  }

  /** Validation message shown under one labelled field, e.g. 'Leave Type'. */
  errorFor(label: string): Locator {
    return this.page.locator('.oxd-input-group', { hasText: label }).locator('.oxd-input-field-error-message');
  }

  async recordCountText(): Promise<string> {
    return (await this.recordCount.first().textContent())?.trim() ?? '';
  }
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
