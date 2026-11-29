import type { Locator, Page } from '@playwright/test';

/**
 * OrangeHRM Login & Password Reset Page Object (SRP: <= 250 lines, zero expect()).
 */
export class LoginPage {
  readonly heading: Locator;
  readonly usernameInput: Locator;
  readonly passwordInput: Locator;
  readonly loginButton: Locator;
  readonly forgotPasswordLink: Locator;
  readonly errorAlert: Locator;
  readonly fieldErrors: Locator;
  readonly resetPasswordButton: Locator;
  readonly cancelButton: Locator;
  readonly body: Locator;

  constructor(private readonly page: Page) {
    this.heading = page.getByRole('heading').first();
    this.usernameInput = page.getByRole('textbox', { name: 'Username', exact: true });
    this.passwordInput = page.getByRole('textbox', { name: 'Password', exact: true });
    this.loginButton = page.getByRole('button', { name: 'Login', exact: true });
    this.forgotPasswordLink = page.getByText('Forgot your password?');
    this.errorAlert = page.getByRole('alert');
    this.fieldErrors = page.locator('.oxd-input-field-error-message');
    this.resetPasswordButton = page.getByRole('button', { name: 'Reset Password', exact: true });
    this.cancelButton = page.getByRole('button', { name: 'Cancel', exact: true });
    this.body = page.locator('body');
  }

  async open(): Promise<void> {
    await this.page.goto('/web/index.php/auth/login');
  }

  async submitCredentials(username: string, password: string): Promise<void> {
    await this.usernameInput.fill(username);
    await this.passwordInput.fill(password);
    await this.loginButton.click();
  }

  async submitEmpty(): Promise<void> {
    await this.loginButton.click();
  }

  async openForgotPassword(): Promise<void> {
    await this.forgotPasswordLink.click();
  }

  async requestPasswordReset(username: string): Promise<void> {
    await this.usernameInput.fill(username);
    await this.resetPasswordButton.click();
  }
}
