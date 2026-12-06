import type { Locator, Page } from '@playwright/test';
import type { StatelessHelperContract } from '@contracts/stateless-helper.contract';

/**
 * Shared OrangeHRM form controls: the custom oxd dropdowns and the employee
 * autocomplete ("Type for hints..."). A stateless helper — it operates on a
 * locator passed in and owns no single root (v0.53.0 StatelessHelperContract).
 * Locators and actions only — no assertions.
 *
 * Autocomplete matching is whitespace-flexible: the app renders a missing
 * middle name as a double space ("John  Doe"), so options are matched on
 * their name tokens joined by \s+ rather than on exact text.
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
    // The hint API is slow under load on the shared demo; give the
    // suggestion list a longer budget than the 10s action timeout.
    await this.page
      .locator('.oxd-autocomplete-option', { hasText: flexibleNamePattern(option) })
      .first()
      .click({ timeout: 30000 });
    // Do not proceed until the selection has registered in the input: under
    // load the app can still be settling and a Search clicked too early
    // submits without the filter. The rendered value may carry a middle
    // name or a double space for a missing one, so match flexibly.
    const pattern = flexibleNamePattern(option).source;
    await this.page.waitForFunction(
      ([element, source]) =>
        new RegExp(source as string).test((element as HTMLInputElement | null)?.value ?? ''),
      [await input.elementHandle(), pattern],
      { timeout: 30000 },
    );
  }

  /** Visible text of a dropdown's current selection. */
  async selectedText(dropdown: Locator): Promise<string> {
    return (await dropdown.textContent())?.trim() ?? '';
  }
}

/** Regex matching a full name by its first and last tokens, allowing any
 * middle name (or a double space for a missing one) in between. The user
 * menu shows first+last, but the hint option renders first+middle+last,
 * so an exact full-name match misses whenever a middle name exists. */
export function flexibleNamePattern(fullName: string): RegExp {
  const tokens = fullName.split(/\s+/).filter(Boolean);
  if (tokens.length <= 1) {
    return new RegExp(`^\\s*${tokens.map((word) => escapeRegExp(word)).join('')}\\s*$`);
  }
  return new RegExp(
    `^\\s*${escapeRegExp(tokens[0])}\\s+.*${escapeRegExp(tokens[tokens.length - 1])}\\s*$`,
  );
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
