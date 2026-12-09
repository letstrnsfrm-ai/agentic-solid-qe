import type { Page } from '@playwright/test';
import { TeamsPanelComponent } from '@components/teams-panel.component';

export class TeamsPage {
  readonly panel: TeamsPanelComponent;

  constructor(private readonly page: Page) {
    this.panel = new TeamsPanelComponent(page);
  }

  async open(): Promise<void> {
    await this.page.goto('/teams');
  }

  async openNew(): Promise<void> {
    await this.page.goto('/teams/new');
  }

  async openDetail(teamId: number): Promise<void> {
    await this.page.goto(`/teams/${teamId}/edit`);
  }
}
