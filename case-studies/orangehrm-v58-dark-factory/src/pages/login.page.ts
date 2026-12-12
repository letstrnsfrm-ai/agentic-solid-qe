import type { Locator, Page } from '@playwright/test';

export class LoginPage {
  readonly usernameInput: Locator;
  readonly passwordInput: Locator;
  readonly submitButton: Locator;
  readonly heading: Locator;
  readonly errorAlert: Locator;
  readonly forgotPasswordLink: Locator;

  constructor(private readonly page: Page) {
    this.usernameInput = page.locator('input[name="username"]');
    this.passwordInput = page.locator('input[name="password"]');
    this.submitButton = page.locator('button[type="submit"]');
    this.heading = page.getByRole('heading', { name: 'Login' });
    this.errorAlert = page.locator('.oxd-alert-content-text');
    this.forgotPasswordLink = page.getByText('Forgot your password?');
  }

  async goto(): Promise<void> {
    await this.page.goto('/web/index.php/auth/login');
    await this.usernameInput.waitFor({ state: 'visible', timeout: 20_000 });
  }

  async login(username: string, password: string): Promise<void> {
    await this.usernameInput.fill(username);
    await this.passwordInput.fill(password);
    await this.submitButton.click();
  }

  async attemptLogin(username: string, password: string): Promise<void> {
    await this.login(username, password);
    // Rejection surfaces either as an alert banner or inline Required messages.
    await Promise.race([
      this.errorAlert.waitFor({ state: 'visible', timeout: 20_000 }),
      this.page.locator('.oxd-input-field-error-message').first().waitFor({ state: 'visible', timeout: 20_000 }),
    ]).catch(() => undefined);
  }

  async errorText(): Promise<string> {
    await this.errorAlert.waitFor({ state: 'visible', timeout: 20_000 });
    return (await this.errorAlert.textContent())?.trim() ?? '';
  }

  async validationMessages(): Promise<string[]> {
    const msgs = this.page.locator('.oxd-input-field-error-message');
    await msgs.first().waitFor({ state: 'visible', timeout: 15_000 }).catch(() => undefined);
    return (await msgs.allTextContents()).map((t) => t.trim()).filter(Boolean);
  }

  async brandText(): Promise<string> {
    const brand = this.page.locator('.orangehrm-login-branding, img[alt="company-branding"]').first();
    await brand.waitFor({ state: 'visible', timeout: 15_000 }).catch(() => undefined);
    return (await this.page.locator('body').innerText()).replace(/\s+/g, ' ');
  }

  async openForgotPassword(): Promise<void> {
    await this.forgotPasswordLink.click();
  }

  async resetPasswordHeading(): Promise<string> {
    const h = this.page.getByRole('heading', { name: /Reset Password/i });
    await h.waitFor({ state: 'visible', timeout: 20_000 });
    return (await h.textContent())?.trim() ?? '';
  }

  currentPath(): string {
    return new URL(this.page.url()).pathname;
  }
}
