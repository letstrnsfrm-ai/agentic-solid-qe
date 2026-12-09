import type { Locator, Page } from '@playwright/test';
import type { IdentifiableComponent } from '@contracts/identifiable-component.contract';

export class TaskDetailComponent implements IdentifiableComponent {
  readonly root: Locator;
  readonly backToProjectButton: Locator;
  readonly markDoneButton: Locator;
  readonly deleteTaskButton: Locator;
  readonly confirmDeleteButton: Locator;
  readonly commentButton: Locator;

  constructor(private readonly page: Page) {
    this.root = this.page.locator('main');
    this.backToProjectButton = this.page.getByRole('button', { name: /back to project/i });
    this.markDoneButton = this.page.getByRole('button', { name: /mark done|done|undone/i }).first();
    this.deleteTaskButton = this.page.getByRole('button', { name: /^delete$/i }).first();
    this.confirmDeleteButton = this.page.getByRole('button', { name: /^do it$/i }).or(this.page.getByRole('dialog').getByRole('button', { name: /delete|confirm/i })).first();
    this.commentButton = this.page.getByRole('button', { name: /^comment$/i });
  }

  titleHeading(title: string): Locator {
    return this.root.getByRole('heading', { name: title }).first();
  }

  async toggleDone(): Promise<void> {
    await this.markDoneButton.click();
  }

  async deleteTask(): Promise<void> {
    await this.deleteTaskButton.click();
  }
}
