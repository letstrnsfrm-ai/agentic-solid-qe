import type { Locator, Page } from '@playwright/test';
import type { IdentifiableComponent } from '@contracts/identifiable-component.contract';

export class LabelsPanelComponent implements IdentifiableComponent {
  readonly root: Locator;
  readonly newLabelLink: Locator;
  readonly heading: Locator;
  readonly titleInput: Locator;
  readonly createButton: Locator;
  readonly saveButton: Locator;
  readonly deleteButton: Locator;
  readonly confirmDeleteButton: Locator;

  constructor(private readonly page: Page) {
    this.root = this.page.locator('main');
    this.newLabelLink = this.page.getByRole('link', { name: /new label/i });
    this.heading = this.page.getByRole('heading', { name: /manage labels/i });
    this.titleInput = this.page.getByRole('textbox', { name: /^title$/i });
    this.createButton = this.page.getByRole('button', { name: /^create$/i });
    this.saveButton = this.page.getByRole('button', { name: /^save$/i });
    this.deleteButton = this.page.getByRole('button', { name: /^delete$/i }).first();
    this.confirmDeleteButton = this.page.getByRole('button', { name: /do it|delete|confirm/i }).last();
  }

  async createLabel(title: string): Promise<void> {
    await this.newLabelLink.click();
    await this.titleInput.fill(title);
    await this.createButton.click();
  }

  labelEntry(title: string): Locator {
    return this.root.getByText(title).first();
  }
}
