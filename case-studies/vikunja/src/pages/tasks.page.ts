import type { Page } from '@playwright/test';
import { TaskQuickAddComponent } from '@components/task-quick-add.component';
import { TaskDetailComponent } from '@components/task-detail.component';
import { HeaderBarComponent } from '@components/header-bar.component';

export class TasksPage {
  readonly quickAdd: TaskQuickAddComponent;
  readonly detail: TaskDetailComponent;
  readonly headerBar: HeaderBarComponent;

  constructor(private readonly page: Page) {
    this.quickAdd = new TaskQuickAddComponent(page);
    this.detail = new TaskDetailComponent(page);
    this.headerBar = new HeaderBarComponent(page);
  }

  async openOverview(): Promise<void> {
    await this.page.goto('/');
  }

  async openUpcoming(): Promise<void> {
    await this.page.goto('/tasks/by/upcoming');
  }

  async openProjectView(projectId: number, viewId?: number): Promise<void> {
    await this.page.goto(viewId ? `/projects/${projectId}/${viewId}` : `/projects/${projectId}`);
  }

  async openTask(taskId: number): Promise<void> {
    await this.page.goto(`/tasks/${taskId}`);
  }
}
