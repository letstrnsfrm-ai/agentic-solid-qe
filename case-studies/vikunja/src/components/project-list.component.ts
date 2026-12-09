import type { Locator, Page } from '@playwright/test';
import type { IdentifiableComponent } from '@contracts/identifiable-component.contract';

export class ProjectListComponent implements IdentifiableComponent {
  readonly root: Locator;
  readonly newProjectLink: Locator;
  readonly newSavedFilterLink: Locator;
  readonly showArchivedCheckbox: Locator;

  constructor(private readonly page: Page) {
    this.root = this.page.locator('main');
    this.newProjectLink = this.page.getByRole('link', { name: /new project/i });
    this.newSavedFilterLink = this.page.getByRole('link', { name: /new saved filter/i });
    this.showArchivedCheckbox = this.page.getByRole('checkbox', { name: /show archived/i });
  }

  projectLink(title: string): Locator {
    return this.root.getByRole('link', { name: title }).first();
  }

  sidebarProjectLink(title: string): Locator {
    return this.page.getByRole('navigation', { name: /projects/i }).getByRole('link', { name: title }).first();
  }

  async openNewProject(): Promise<void> {
    await this.newProjectLink.click();
  }

  async toggleShowArchived(): Promise<void> {
    await this.page.getByText(/show archived/i).click();
  }
}
