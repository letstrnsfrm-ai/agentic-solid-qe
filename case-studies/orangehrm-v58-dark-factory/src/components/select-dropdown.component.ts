import type { Locator, Page } from '@playwright/test';
import type { StatelessHelperContract } from '@contracts/stateless-helper.contract';

const PLACEHOLDERS = new Set(['-- Select --', 'No Records Found', '']);

/**
 * Stateless helper for OrangeHRM oxd select dropdowns, scoped by the
 * surrounding input-group label. API-backed options replace a loading
 * placeholder asynchronously, so option reads poll until real values
 * appear; the dropdown closes via toggle-click (Escape does not close).
 */
export class SelectDropdown implements StatelessHelperContract {
  readonly stateless = true as const;

  constructor(private readonly page: Page) {}

  private group(label: string): Locator {
    return this.page.locator('.oxd-input-group', { hasText: label }).first();
  }

  private async open(label: string): Promise<void> {
    const toggle = this.group(label).locator('.oxd-select-text');
    const alreadyOpen = await this.page
      .locator('.oxd-select-option')
      .first()
      .isVisible()
      .catch(() => false);
    if (!alreadyOpen) {
      await toggle.click({ timeout: 10_000 }).catch(async () => {
        // The select node can detach while the form re-renders; re-resolve once.
        await this.page.waitForFunction(
          (ms: number) => new Promise((resolve) => setTimeout(resolve, ms)),
          800,
        );
        await toggle.click();
      });
    }
    await this.page.locator('.oxd-select-option').first().waitFor({ state: 'visible', timeout: 15_000 });
  }

  async options(label: string): Promise<string[]> {
    await this.open(label);
    const deadline = Date.now() + 12_000;
    let opts: string[] = [];
    while (Date.now() < deadline) {
      opts = (await this.page.locator('.oxd-select-option').allTextContents()).map((t) => t.trim());
      if (opts.some((o) => !PLACEHOLDERS.has(o))) break;
      await this.page.waitForFunction(
        (ms: number) => new Promise((resolve) => setTimeout(resolve, ms)),
        300,
      );
    }
    await this.group(label).locator('.oxd-select-text').click().catch(() => undefined);
    return opts;
  }

  /** Picks the named option, or the first real option when none is named. Returns what was picked. */
  async select(label: string, option?: string): Promise<string | null> {
    await this.open(label);
    const deadline = Date.now() + 12_000;
    let target = option ?? null;
    while (Date.now() < deadline) {
      const opts = (await this.page.locator('.oxd-select-option').allTextContents()).map((t) => t.trim());
      if (target && opts.includes(target)) break;
      if (!target) {
        target = opts.find((o) => !PLACEHOLDERS.has(o)) ?? null;
        if (target) break;
      }
      await this.page.waitForFunction(
        (ms: number) => new Promise((resolve) => setTimeout(resolve, ms)),
        300,
      );
    }
    if (!target) {
      await this.group(label).locator('.oxd-select-text').click().catch(() => undefined);
      return null;
    }
    await this.page.locator('.oxd-select-option', { hasText: target }).first().click();
    return target;
  }

  async selectedText(label: string): Promise<string> {
    return (await this.group(label).locator('.oxd-select-text').textContent())?.trim() ?? '';
  }
}
