import type { Page } from '@playwright/test';
import { ProjectListComponent } from '@components/project-list.component';
import { ProjectFormComponent } from '@components/project-form.component';

export class ProjectsPage {
  readonly list: ProjectListComponent;
  readonly form: ProjectFormComponent;

  constructor(private readonly page: Page) {
    this.list = new ProjectListComponent(page);
    this.form = new ProjectFormComponent(page);
  }

  async openList(): Promise<void> {
    await this.page.goto('/projects');
  }

  async openNew(): Promise<void> {
    await this.page.goto('/projects/new');
  }

  async openEdit(projectId: number): Promise<void> {
    await this.page.goto(`/projects/${projectId}/settings/edit`);
  }

  async openProject(projectId: number): Promise<void> {
    await this.page.goto(`/projects/${projectId}`);
  }
}
