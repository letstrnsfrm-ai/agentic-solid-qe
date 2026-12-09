import type { Page } from '@playwright/test';
import { FilterFormComponent } from '@components/filter-form.component';

export class FiltersPage {
  readonly form: FilterFormComponent;

  constructor(private readonly page: Page) {
    this.form = new FilterFormComponent(page);
  }

  async openNew(): Promise<void> {
    await this.page.goto('/filters/new');
  }

  async openFilter(filterId: number): Promise<void> {
    await this.page.goto(`/projects/${filterId}`);
  }
}
