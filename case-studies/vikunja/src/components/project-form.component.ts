import type { Locator, Page } from '@playwright/test';
import type { IdentifiableComponent } from '@contracts/identifiable-component.contract';

export class ProjectFormComponent implements IdentifiableComponent {
  readonly root: Locator;
  readonly titleInput: Locator;
  readonly identifierInput: Locator;
  readonly createButton: Locator;
  readonly saveButton: Locator;
  readonly deleteButton: Locator;
  readonly confirmDeleteButton: Locator;
  readonly cancelButton: Locator;
  readonly archiveButton: Locator;

  constructor(private readonly page: Page) {
    this.root = this.page.locator('form, [role="dialog"], main').first();
    this.titleInput = this.page.getByRole('textbox', { name: /^title$/i });
    this.identifierInput = this.page.getByRole('textbox', { name: /project identifier/i });
    this.createButton = this.page.getByRole('button', { name: /^create$/i });
    this.saveButton = this.page.getByRole('button', { name: /^save$/i });
    this.deleteButton = this.page.getByRole('button', { name: /^delete$/i });
    this.confirmDeleteButton = this.page.getByRole('button', { name: /do it|delete|confirm/i }).last();
    this.cancelButton = this.page.getByRole('button', { name: /^cancel$/i });
    this.archiveButton = this.page.getByRole('button', { name: /archive/i }).first();
  }

  async createProject(title: string): Promise<void> {
    await this.titleInput.fill(title);
    await this.createButton.click();
  }

  async renameProject(newTitle: string): Promise<void> {
    await this.titleInput.fill(newTitle);
    await this.saveButton.click();
  }

  async deleteProject(): Promise<void> {
    await this.deleteButton.click();
    await this.confirmDeleteButton.click();
  }
}
