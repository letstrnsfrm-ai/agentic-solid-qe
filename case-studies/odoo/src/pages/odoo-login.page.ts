import { Locator, Page } from '@playwright/test';
import { captureMutationReceipt, RpcMutationReceipt } from '@shared/api/mutation-receipt.helper';

/**
 * Odoo 18 Login Page Object (`src/pages/odoo-login.page.ts`).
 * Zero `expect()` calls.
 */
export class OdooLoginPage {
  readonly loginInput: Locator;
  readonly passwordInput: Locator;
  readonly submitButton: Locator;
  readonly alertBanner: Locator;
  readonly userMenuButton: Locator;

  constructor(private readonly page: Page) {
    this.loginInput = page.locator('input[name="login"]');
    this.passwordInput = page.locator('input[name="password"]');
    this.submitButton = page.locator('button[type="submit"]');
    this.alertBanner = page.locator('p.alert.alert-danger, div.alert.alert-danger').first();
    this.userMenuButton = page.locator('.o_user_menu button.dropdown-toggle').first();
  }

  async open(route = '/web/login'): Promise<void> {
    await this.page.goto(route, { waitUntil: 'domcontentloaded' });
    await this.loginInput.waitFor({ state: 'visible', timeout: 10_000 });
  }

  async login(username: string, password: string): Promise<RpcMutationReceipt> {
    await this.loginInput.fill(username);
    await this.passwordInput.fill(password);
    return captureMutationReceipt(
      this.page,
      { urlPattern: '/web/login', method: 'POST', timeoutMs: 15_000 },
      () => this.submitButton.click()
    );
  }

  async submitBlank(): Promise<void> {
    await this.loginInput.fill('');
    await this.passwordInput.fill('');
    await this.submitButton.click();
  }

  async isLoginInputValid(): Promise<boolean> {
    return this.loginInput.evaluate((el) => (el as HTMLInputElement).checkValidity());
  }

  async logout(): Promise<void> {
    await this.userMenuButton.waitFor({ state: 'visible', timeout: 10_000 });
    await this.userMenuButton.click();
    await this.page.getByRole('menuitem', { name: /Log out/i }).click();
    await this.loginInput.waitFor({ state: 'visible', timeout: 15_000 });
  }
}
