import type { Page } from '@playwright/test';
import { LabelsPanelComponent } from '@components/labels-panel.component';

export class LabelsPage {
  readonly panel: LabelsPanelComponent;

  constructor(private readonly page: Page) {
    this.panel = new LabelsPanelComponent(page);
  }

  async open(): Promise<void> {
    await this.page.goto('/labels');
  }
}
