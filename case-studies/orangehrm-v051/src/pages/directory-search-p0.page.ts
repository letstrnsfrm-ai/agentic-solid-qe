import type { Page } from '@playwright/test';
import { ViewDirectorySectionComponent } from "@components/view-directory-section.component";

/**
 * Composed Page Object (SRP: zero expect() calls).
 * Compiled from Session Tape 'directory-search-p0'.
 */
export class DirectorySearchP0Page {
  readonly viewDirectorySection: ViewDirectorySectionComponent;

  constructor(private readonly page: Page) {
    this.viewDirectorySection = new ViewDirectorySectionComponent(page);
  }

  async open(routePath = "/"): Promise<void> {
    const resolved = routePath;
    await this.page.goto(resolved);
  }
}
