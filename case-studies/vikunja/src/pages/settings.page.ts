import type { Page } from '@playwright/test';
import { UserSettingsComponent } from '@components/user-settings.component';

export class SettingsPage {
  readonly settings: UserSettingsComponent;

  constructor(private readonly page: Page) {
    this.settings = new UserSettingsComponent(page);
  }

  async openGeneral(): Promise<void> {
    await this.page.goto('/user/settings/general');
  }

  async openApiTokens(): Promise<void> {
    await this.page.goto('/user/settings/api-tokens');
  }

  async openHome(): Promise<void> {
    await this.page.goto('/');
  }

  async openProjects(): Promise<void> {
    await this.page.goto('/projects');
  }
}
