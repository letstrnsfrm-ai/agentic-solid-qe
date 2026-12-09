import type { Locator, Page } from '@playwright/test';
import type { IdentifiableComponent } from '@contracts/identifiable-component.contract';
import type { UserPersona } from '@data/user.builder';

export class RegisterFormComponent implements IdentifiableComponent {
  readonly root: Locator;
  readonly usernameInput: Locator;
  readonly emailInput: Locator;
  readonly passwordInput: Locator;
  readonly submitButton: Locator;
  readonly loginLink: Locator;

  constructor(private readonly page: Page) {
    this.root = this.page.locator('main');
    this.usernameInput = this.page.getByRole('textbox', { name: /^username$/i });
    this.emailInput = this.page.getByRole('textbox', { name: /email address/i });
    this.passwordInput = this.page.getByRole('textbox', { name: /^password$/i });
    this.submitButton = this.page.getByRole('button', { name: /create account/i });
    this.loginLink = this.page.getByRole('link', { name: /^login$/i });
  }

  async register(user: Pick<UserPersona, 'username' | 'email' | 'password'>): Promise<void> {
    await this.usernameInput.fill(user.username);
    await this.emailInput.fill(user.email ?? '');
    await this.passwordInput.fill(user.password);
    await this.submitButton.click();
  }
}
