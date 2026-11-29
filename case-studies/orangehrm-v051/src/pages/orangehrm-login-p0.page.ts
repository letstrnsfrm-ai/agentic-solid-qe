import type { Page } from '@playwright/test';
import { LoginSectionComponent } from "@components/login-section.component";

/**
 * Composed Page Object (SRP: zero expect() calls).
 * Compiled from Session Tape 'orangehrm-login-p0'.
 */
export class OrangehrmLoginP0Page {
  readonly loginSection: LoginSectionComponent;

  constructor(private readonly page: Page) {
    this.loginSection = new LoginSectionComponent(page);
  }

  async open(routePath = "/"): Promise<void> {
    const resolved = routePath;
    await this.page.goto(resolved);
  }
}
