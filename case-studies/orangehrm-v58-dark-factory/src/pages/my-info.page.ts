import type { Page } from '@playwright/test';

export class MyInfoPage {
  constructor(private readonly page: Page) {}

  async goto(): Promise<void> {
    await this.page.goto('/web/index.php/pim/viewMyDetails');
    await this.page.locator('input[name="firstName"]').waitFor({ state: 'visible', timeout: 20_000 });
  }

  private async fieldValue(name: string): Promise<string> {
    const input = this.page.locator(`input[name="${name}"]`);
    await input.waitFor({ state: 'visible', timeout: 20_000 });
    const deadline = Date.now() + 15_000;
    let value = '';
    while (Date.now() < deadline) {
      value = await input.inputValue();
      if (value) break;
      await this.page.waitForFunction(
        (ms: number) => new Promise((resolve) => setTimeout(resolve, ms)),
        300,
      );
    }
    return value;
  }

  async firstNameValue(): Promise<string> {
    return this.fieldValue('firstName');
  }

  async lastNameValue(): Promise<string> {
    return this.fieldValue('lastName');
  }

  async middleNameValue(): Promise<string> {
    const input = this.page.locator('input[name="middleName"]');
    await input.waitFor({ state: 'visible', timeout: 20_000 });
    // Middle name may legitimately be empty; give the refetch a beat.
    await this.page.waitForFunction(
      (ms: number) => new Promise((resolve) => setTimeout(resolve, ms)),
      800,
    );
    return input.inputValue();
  }

  async tabNames(): Promise<string[]> {
    const tabs = this.page.locator('.orangehrm-tabs-item');
    await tabs.first().waitFor({ state: 'visible', timeout: 20_000 });
    return (await tabs.allTextContents()).map((t) => t.trim()).filter(Boolean);
  }

  /** Opens a My Info tab and returns the visible section heading text. */
  async openTab(name: string): Promise<string> {
    await this.page.locator('.orangehrm-tabs-item', { hasText: name }).first().click();
    const heading = this.page.locator('h6.orangehrm-main-title').first();
    await heading.waitFor({ state: 'visible', timeout: 20_000 });
    await this.page
      .locator('.oxd-loading-spinner')
      .first()
      .waitFor({ state: 'detached', timeout: 15_000 })
      .catch(() => undefined);
    return ((await heading.textContent()) ?? '').trim();
  }

  async attachmentsVisible(): Promise<boolean> {
    const section = this.page.getByText('Attachments', { exact: true }).first();
    await section.scrollIntoViewIfNeeded().catch(() => undefined);
    return section.isVisible().catch(() => false);
  }

  /** Sets middle name and saves; caller is responsible for reverting. */
  async saveMiddleName(value: string): Promise<void> {
    const input = this.page.locator('input[name="middleName"]');
    await input.fill(value);
    const save = this.page
      .locator('form')
      .filter({ has: this.page.locator('input[name="firstName"]') })
      .getByRole('button', { name: 'Save' })
      .first();
    await save.click();
    await this.page
      .locator('.oxd-toast')
      .first()
      .waitFor({ state: 'visible', timeout: 20_000 })
      .catch(() => undefined);
  }
}
