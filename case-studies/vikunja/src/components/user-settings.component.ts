import type { Locator, Page } from '@playwright/test';
import type { IdentifiableComponent } from '@contracts/identifiable-component.contract';

export class UserSettingsComponent implements IdentifiableComponent {
  readonly root: Locator;
  readonly generalLink: Locator;
  readonly apiTokensLink: Locator;
  readonly nameInput: Locator;
  readonly saveButton: Locator;
  readonly createTokenButton: Locator;

  constructor(private readonly page: Page) {
    this.root = this.page.locator('main');
    this.generalLink = this.page.getByRole('link', { name: /general settings/i });
    this.apiTokensLink = this.page.getByRole('link', { name: /api tokens/i });
    this.nameInput = this.page.getByRole('textbox', { name: /my name/i });
    this.saveButton = this.page.getByRole('button', { name: /^save$/i }).first();
    this.createTokenButton = this.page.getByRole('button', { name: /create a token/i });
  }

  async updateDisplayName(name: string): Promise<void> {
    await this.nameInput.fill(name);
    await this.saveButton.click();
  }
}
