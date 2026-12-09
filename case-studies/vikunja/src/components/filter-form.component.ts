import type { Locator, Page } from '@playwright/test';
import type { IdentifiableComponent } from '@contracts/identifiable-component.contract';

export class FilterFormComponent implements IdentifiableComponent {
  readonly root: Locator;
  readonly titleInput: Locator;
  readonly queryInput: Locator;
  readonly createButton: Locator;
  readonly saveButton: Locator;
  readonly deleteButton: Locator;
  readonly confirmDeleteButton: Locator;

  constructor(private readonly page: Page) {
    this.root = this.page.locator('form, [role="dialog"], main').first();
    this.titleInput = this.page.getByRole('textbox', { name: /^title$/i });
    this.queryInput = this.page.getByRole('textbox', { name: /filter query/i });
    this.createButton = this.page.getByRole('button', { name: /create saved filter/i });
    this.saveButton = this.page.getByRole('button', { name: /^save$/i });
    this.deleteButton = this.page.getByRole('button', { name: /^delete$/i });
    this.confirmDeleteButton = this.page.getByRole('button', { name: /do it|delete|confirm/i }).last();
  }

  async createFilter(title: string, query: string): Promise<void> {
    await this.titleInput.fill(title);
    await this.queryInput.fill(query);
    await this.createButton.click();
  }

  sidebarFilterLink(title: string): Locator {
    return this.page.getByRole('navigation', { name: /saved filters/i }).getByRole('link', { name: title }).first();
  }
}
