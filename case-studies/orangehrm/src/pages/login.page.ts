import type { Locator, Page } from '@playwright/test';

/**
 * Login page orchestrator. Holds locators and actions only — no assertions
 * (framework rule: zero expect() in src/).
 */
export class LoginPage {
  readonly usernameInput: Locator;
  readonly passwordInput: Locator;
  readonly submitButton: Locator;
  readonly errorAlert: Locator;
  readonly loginHeading: Locator;

  constructor(private readonly page: Page) {
    this.usernameInput = page.locator('input[name="username"]');
    this.passwordInput = page.locator('input[name="password"]');
    this.submitButton = page.locator('button[type="submit"]');
    this.errorAlert = page.locator('.oxd-alert-content-text');
    this.loginHeading = page.locator('h5.oxd-text--h5');
  }

  async open(): Promise<void> {
    await this.page.goto('/web/index.php/auth/login');
  }

  async login(username: string, password: string): Promise<void> {
    await this.usernameInput.fill(username);
    await this.passwordInput.fill(password);
    await this.submitButton.click();
  }

  async loginErrorText(): Promise<string> {
    return (await this.errorAlert.first().textContent())?.trim() ?? '';
  }
}
