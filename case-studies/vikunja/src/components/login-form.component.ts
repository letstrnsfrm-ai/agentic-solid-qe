import type { Locator, Page } from '@playwright/test';
import type { ErrorBannerContract } from '@contracts/error-banner.contract';
import type { IdentifiableComponent } from '@contracts/identifiable-component.contract';
import type { UserPersona } from '@data/user.builder';

export class LoginFormComponent implements IdentifiableComponent, ErrorBannerContract {
  readonly root: Locator;
  readonly usernameInput: Locator;
  readonly passwordInput: Locator;
  readonly submitButton: Locator;
  readonly errorBanner: Locator;
  readonly createAccountLink: Locator;

  constructor(private readonly page: Page) {
    this.root = this.page.locator('main');
    this.usernameInput = this.page.getByRole('textbox', { name: /username or email/i });
    this.passwordInput = this.page.getByRole('textbox', { name: /^password$/i });
    this.submitButton = this.page.getByRole('button', { name: /^login$/i });
    // @locator-fallback: Vikunja auth errors sometimes render Bulma notification banners without role="alert"
    this.errorBanner = this.page.getByRole('alert').or(this.page.locator('.message.danger, .notification.is-danger')).first();
    this.createAccountLink = this.page.getByRole('link', { name: /create account/i });
  }

  async submitCredentials(user: Pick<UserPersona, 'username' | 'password'>): Promise<void> {
    await this.usernameInput.fill(user.username);
    await this.passwordInput.fill(user.password);
    await this.submitButton.click();
  }

  async getErrorMessage(): Promise<string> {
    return ((await this.errorBanner.textContent()) ?? '').trim();
  }

  async dismissError(): Promise<void> {
    const closeBtn = this.errorBanner.getByRole('button').first();
    if (await closeBtn.isVisible().catch(() => false)) await closeBtn.click();
  }
}
