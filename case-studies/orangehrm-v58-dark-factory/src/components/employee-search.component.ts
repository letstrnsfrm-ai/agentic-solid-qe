import type { Locator, Page } from '@playwright/test';
import type { IdentifiableComponent } from '@contracts/identifiable-component.contract';
import { waitForAutocompleteSettled } from '@shared/ui/autocomplete';

/**
 * Employee-name autocomplete field (labelled input group). Typing a name
 * and picking the matching suggestion is the only way the filter value
 * registers; free text alone is ignored by OrangeHRM search forms.
 */
export class EmployeeSearch implements IdentifiableComponent {
  readonly root: Locator;

  constructor(
    private readonly page: Page,
    label = 'Employee Name',
  ) {
    this.root = page.locator('.oxd-input-group', { hasText: label }).first();
  }

  private get input(): Locator {
    return this.root.locator('input').first();
  }

  /** Types the name, waits for suggestions, picks the first real one. Returns picked text or null. */
  async pickEmployee(name: string): Promise<string | null> {
    await this.input.click();
    await this.input.fill(name);
    const options = await waitForAutocompleteSettled(this.page);
    const texts = (await options.allTextContents()).map((t) => t.trim());
    const real = texts.find((t) => t && !/No Records Found/i.test(t));
    if (!real) return null;
    await options.filter({ hasText: real }).first().click();
    return real;
  }

  /** Types a name and returns the settled suggestion texts without picking. */
  async suggestionsFor(name: string): Promise<string[]> {
    await this.input.click();
    await this.input.fill(name);
    const options = await waitForAutocompleteSettled(this.page);
    return (await options.allTextContents()).map((t) => t.trim()).filter(Boolean);
  }
}
