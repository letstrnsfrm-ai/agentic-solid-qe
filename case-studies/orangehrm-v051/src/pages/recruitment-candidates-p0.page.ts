import type { Page } from '@playwright/test';
import { ViewCandidatesSectionComponent } from "@components/view-candidates-section.component";

/**
 * Composed Page Object (SRP: zero expect() calls).
 * Compiled from Session Tape 'recruitment-candidates-p0'.
 */
export class RecruitmentCandidatesP0Page {
  readonly viewCandidatesSection: ViewCandidatesSectionComponent;

  constructor(private readonly page: Page) {
    this.viewCandidatesSection = new ViewCandidatesSectionComponent(page);
  }

  async open(routePath = "/"): Promise<void> {
    const resolved = routePath;
    await this.page.goto(resolved);
  }
}
