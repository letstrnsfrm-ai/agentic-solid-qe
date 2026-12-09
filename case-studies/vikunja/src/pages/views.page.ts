import type { Page } from '@playwright/test';
import { ProjectViewsComponent } from '@components/project-views.component';
import { TaskQuickAddComponent } from '@components/task-quick-add.component';

export class ViewsPage {
  readonly views: ProjectViewsComponent;
  readonly quickAdd: TaskQuickAddComponent;

  constructor(private readonly page: Page) {
    this.views = new ProjectViewsComponent(page);
    this.quickAdd = new TaskQuickAddComponent(page);
  }

  async openProject(projectId: number): Promise<void> {
    await this.page.goto(`/projects/${projectId}`);
  }
}
