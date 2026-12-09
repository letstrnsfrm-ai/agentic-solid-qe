import type { Locator, Page } from '@playwright/test';
import type { IdentifiableComponent } from '@contracts/identifiable-component.contract';

export class TeamsPanelComponent implements IdentifiableComponent {
  readonly root: Locator;
  readonly heading: Locator;
  readonly createTeamLink: Locator;
  readonly teamNameInput: Locator;
  readonly createButton: Locator;
  readonly saveButton: Locator;
  readonly deleteTeamButton: Locator;
  readonly confirmDeleteButton: Locator;
  readonly memberSearchInput: Locator;
  readonly addToTeamButton: Locator;
  readonly membersTable: Locator;

  constructor(private readonly page: Page) {
    this.root = this.page.locator('main');
    this.heading = this.page.getByRole('heading', { name: /^teams$/i });
    this.createTeamLink = this.root.getByRole('link', { name: /create a team/i }).first();
    this.teamNameInput = this.page.getByRole('textbox', { name: /team name/i });
    this.createButton = this.page.getByRole('button', { name: /^create$/i });
    this.saveButton = this.page.getByRole('button', { name: /^save$/i });
    this.deleteTeamButton = this.root.getByRole('button', { name: /delete the team/i });
    this.confirmDeleteButton = this.page.getByRole('button', { name: /do it/i });
    this.memberSearchInput = this.root.getByRole('combobox', { name: /type to search a user/i });
    this.addToTeamButton = this.root.getByRole('button', { name: /add to team/i });
    this.membersTable = this.root.getByRole('table');
  }

  async createTeam(name: string): Promise<void> {
    await this.createTeamLink.click();
    await this.teamNameInput.fill(name);
    await this.createButton.click();
  }

  teamLink(name: string): Locator {
    return this.root.getByRole('link', { name, exact: true }).first();
  }

  async openTeam(name: string): Promise<void> {
    await this.teamLink(name).click();
  }

  memberOption(username: string): Locator {
    return this.page.getByRole('option', { name: new RegExp(username, 'i') }).first();
  }

  async addMember(username: string): Promise<void> {
    await this.memberSearchInput.click();
    await this.memberSearchInput.pressSequentially(username, { delay: 20 });
    await this.memberOption(username).click();
    await this.addToTeamButton.click();
  }

  memberCell(username: string): Locator {
    return this.membersTable.getByRole('cell', { name: new RegExp(username, 'i') }).first();
  }

  async deleteCurrentTeam(): Promise<void> {
    await this.deleteTeamButton.click();
    await this.confirmDeleteButton.click();
  }
}
