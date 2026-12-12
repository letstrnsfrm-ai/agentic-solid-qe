import type { Locator, Page } from '@playwright/test';

/**
 * OrangeHRM employee-name autocomplete: typing shows a "Searching...."
 * placeholder for ~1.5s before real suggestions (or "No Records Found")
 * replace it. Wait for the placeholder to clear before reading options.
 */
export async function waitForAutocompleteSettled(page: Page): Promise<Locator> {
  const options = page.locator('.oxd-autocomplete-option');
  await options.first().waitFor({ state: 'visible', timeout: 15_000 });
  const deadline = Date.now() + 15_000;
  while (Date.now() < deadline) {
    const texts = await options.allTextContents();
    if (texts.length > 0 && !texts.every((t) => /Searching/i.test(t))) return options;
    await page.waitForFunction(
      (ms: number) => new Promise((resolve) => setTimeout(resolve, ms)),
      200,
    );
  }
  return options;
}
