import type { Page } from '@playwright/test';
import type { StatelessHelperContract } from '@contracts/stateless-helper.contract';

/**
 * OrangeHRM custom dropdown (oxd-select) helper. OrangeHRM dropdowns are not
 * native <select> elements: click the select box, then click the option text
 * in the dropdown list. Shared by every list-filter page object. Stateless —
 * it operates on the caller's form group and owns no single root.
 */
export class SelectDropdown implements StatelessHelperContract {
  readonly stateless = true as const;

  constructor(private readonly page: Page) {}

  /** Open the dropdown for the filter group labelled `groupLabel` and pick `optionText`. */
  async select(groupLabel: string, optionText: string): Promise<void> {
    const group = this.page.locator('.oxd-input-group', { hasText: groupLabel }).first();
    await group.locator('.oxd-select-text').click();
    await this.page
      .locator('.oxd-select-dropdown .oxd-select-option', { hasText: optionText })
      .first()
      .click();
  }

  /** Open the dropdown for `groupLabel` and return the visible option texts. */
  async options(groupLabel: string): Promise<string[]> {
    const group = this.page.locator('.oxd-input-group', { hasText: groupLabel }).first();
    await group.locator('.oxd-select-text').click();
    await this.page.locator('.oxd-select-option').first().waitFor({ state: 'visible' });
    return (await this.page.locator('.oxd-select-option').allTextContents()).map((text) => text.trim());
  }
}
