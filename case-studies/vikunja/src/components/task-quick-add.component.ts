import type { Locator, Page } from '@playwright/test';
import type { IdentifiableComponent } from '@contracts/identifiable-component.contract';

export class TaskQuickAddComponent implements IdentifiableComponent {
  readonly root: Locator;
  readonly taskInput: Locator;
  readonly addButton: Locator;
  readonly sortButton: Locator;
  readonly filtersButton: Locator;

  constructor(private readonly page: Page) {
    this.root = this.page.locator('main');
    this.taskInput = this.page.getByRole('textbox', { name: /add a task/i });
    this.addButton = this.page.getByRole('button', { name: /^add$/i });
    this.sortButton = this.page.getByRole('button', { name: /^sort$/i });
    this.filtersButton = this.page.getByRole('button', { name: /^filters$/i });
  }

  async addTask(title: string): Promise<void> {
    await this.taskInput.fill(title);
    await this.addButton.click();
  }

  taskLink(title: string): Locator {
    return this.root.getByRole('link', { name: title }).first();
  }

  taskCheckbox(title: string): Locator {
    return this.root.getByRole('listitem').or(this.root.getByRole('row')).filter({ hasText: title }).getByRole('checkbox').first();
  }
}
