import type { Locator, Page } from '@playwright/test';
import type { StatelessHelperContract } from '@contracts/stateless-helper.contract';

/**
 * Shared OrangeHRM form controls: the custom oxd dropdowns and the employee
 * autocomplete ("Type for hints..."). Locators and actions only — no
 * assertions (framework rule: zero expect() in src/).
 */
export class Dropdown implements StatelessHelperContract {
  readonly stateless = true as const;
  constructor(private readonly page: Page) {}

  /** Pick an option from a custom oxd dropdown. */
  async select(dropdown: Locator, option: string): Promise<void> {
    await dropdown.click();
    await this.page
      .locator('.oxd-select-option', { hasText: new RegExp(`^${escapeRegExp(option)}$`) })
      .first()
      .click();
  }

  /** Type into an autocomplete input and pick the matching suggestion. */
  async selectAutocomplete(input: Locator, query: string, option: string): Promise<void> {
    await input.fill(query);
    await this.page
      .locator('.oxd-autocomplete-option', { hasText: new RegExp(`^${escapeRegExp(option)}$`) })
      .first()
      .click();
    // Do not proceed until the selection has registered in the input: under
    // load the app can still be settling and a Search clicked too early
    // submits without the filter.
    await this.page.waitForFunction(
      ([element, expected]) => (element as HTMLInputElement).value === expected,
      [await input.elementHandle(), option],
    );
  }

  /** Visible text of a dropdown's current selection. */
  async selectedText(dropdown: Locator): Promise<string> {
    return (await dropdown.textContent())?.trim() ?? '';
  }
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
