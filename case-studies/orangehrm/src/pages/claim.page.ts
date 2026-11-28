import type { Locator, Page } from '@playwright/test';

/**
 * Claim page orchestrator (Employee Claims list, Assign Claim form,
 * Submit Claim form). Locators and actions only — no assertions.
 *
 * The Claim module lands on the Employee Claims list
 * (/claim/viewAssignClaim), which carries the search filters and the
 * Assign Claim button.
 */
export class ClaimPage {
  readonly heading: Locator;
  readonly recordCount: Locator;
  readonly tableHeaders: Locator;
  readonly dataRows: Locator;
  readonly filterTitle: Locator;
  readonly assignClaimButton: Locator;
  readonly submitClaimNavLink: Locator;
  readonly createClaimHeading: Locator;
  readonly createButton: Locator;
  readonly cancelButton: Locator;

  constructor(private readonly page: Page) {
    this.heading = page.locator('h6.oxd-text', { hasText: 'Claim' });
    // "(N) Records Found" / "(1) Record Found" line under the list table.
    this.recordCount = page.locator('.orangehrm-horizontal-padding .oxd-text');
    this.tableHeaders = page.locator('.oxd-table-header-cell');
    // Includes the header row at index 0; first data row is index 1.
    this.dataRows = page.locator('.oxd-table-row');
    this.filterTitle = page.locator('.oxd-table-filter-title', { hasText: 'Employee Claims' });
    this.assignClaimButton = page.locator('button.oxd-button', { hasText: 'Assign Claim' });
    this.submitClaimNavLink = page.locator('a.oxd-topbar-body-nav-tab-item', { hasText: 'Submit Claim' });
    this.createClaimHeading = page.locator('h6.oxd-text', { hasText: 'Create Claim Request' });
    this.createButton = page.locator('button.oxd-button', { hasText: 'Create' });
    this.cancelButton = page.locator('button.oxd-button', { hasText: 'Cancel' });
  }

  async open(): Promise<void> {
    await this.page.goto('/web/index.php/claim/viewAssignClaim');
  }

  /** Reference Id of the first listed claim (first cell of the first data row). */
  async firstReferenceId(): Promise<string> {
    return (await this.dataRows.nth(1).locator('.oxd-table-cell').first().innerText()).trim();
  }

  /** Reference Id is an autocomplete: type the id, pick the option, search. */
  async searchByReferenceId(referenceId: string): Promise<void> {
    const input = this.page
      .locator('.oxd-input-group', { hasText: 'Reference Id' })
      .locator('input[placeholder="Type for hints..."]');
    await input.fill(referenceId);
    await this.page.locator('.oxd-autocomplete-option', { hasText: referenceId }).first().click();
    await this.page.locator('button.oxd-button', { hasText: 'Search' }).click();
  }

  async openAssignClaim(): Promise<void> {
    await this.assignClaimButton.click();
  }

  async openSubmitClaim(): Promise<void> {
    await this.submitClaimNavLink.click();
  }

  formLabel(label: string): Locator {
    return this.page.locator('.oxd-input-group__label-wrapper label', { hasText: label });
  }
}
