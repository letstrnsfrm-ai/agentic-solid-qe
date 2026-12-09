import type { Locator, Page } from '@playwright/test';
import type { IdentifiableComponent } from '@contracts/identifiable-component.contract';

export class ProjectViewsComponent implements IdentifiableComponent {
  readonly root: Locator;
  readonly listTab: Locator;
  readonly ganttTab: Locator;
  readonly tableTab: Locator;
  readonly kanbanTab: Locator;
  readonly addBucketButton: Locator;
  readonly tableElement: Locator;

  constructor(private readonly page: Page) {
    this.root = this.page.locator('main');
    this.listTab = this.page.getByRole('link', { name: /^list$/i });
    this.ganttTab = this.page.getByRole('link', { name: /^gantt$/i });
    this.tableTab = this.page.getByRole('link', { name: /^table$/i });
    this.kanbanTab = this.page.getByRole('link', { name: /^kanban$/i });
    this.addBucketButton = this.page.getByRole('button', { name: /create a bucket|add bucket/i }).first();
    this.tableElement = this.page.locator('table').first();
  }

  async switchTo(view: 'list' | 'gantt' | 'table' | 'kanban'): Promise<void> {
    if (view === 'list') await this.listTab.click();
    else if (view === 'gantt') await this.ganttTab.click();
    else if (view === 'table') await this.tableTab.click();
    else await this.kanbanTab.click();
  }

  async createKanbanBucket(title: string): Promise<void> {
    await this.addBucketButton.click();
    const input = this.page.getByRole('textbox').last();
    await input.fill(title);
    await input.press('Enter');
  }
}
