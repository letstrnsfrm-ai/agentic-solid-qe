import type { Locator, Page } from '@playwright/test';
import type { IdentifiableComponent } from '@contracts/identifiable-component.contract';

/**
 * Atomic SRP Component (<= 150 lines, zero expect() calls).
 * Compiled from Session Tape 'orangehrm-login-p0'.
 */
export class LoginSectionComponent implements IdentifiableComponent {
  readonly root: Locator;
  readonly usernameTextbox: Locator;
  readonly passwordTextbox: Locator;
  readonly loginButton: Locator;

  constructor(page: Page) {
    this.root = page.locator('body');
    this.usernameTextbox = this.root.getByRole("textbox", { name: "Username", exact: true });
    this.passwordTextbox = this.root.getByRole("textbox", { name: "Password", exact: true });
    this.loginButton = this.root.getByRole("button", { name: "Login", exact: true });
  }
}
