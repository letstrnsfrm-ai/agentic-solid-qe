import type { Locator, Page } from '@playwright/test';
import type { IdentifiableComponent } from '@contracts/identifiable-component.contract';

/**
 * Atomic SRP Component (<= 150 lines, zero expect() calls).
 * Compiled from Session Tape 'recruitment-candidates-p0'.
 */
export class ViewCandidatesSectionComponent implements IdentifiableComponent {
  readonly root: Locator;
  readonly vacanciesLink: Locator;
  readonly candidatesHeading: Locator;

  constructor(page: Page) {
    this.root = page.locator('body');
    this.vacanciesLink = this.root.getByRole("link", { name: "Vacancies", exact: true });
    this.candidatesHeading = this.root.getByRole("heading", { name: "Candidates", exact: true });
  }
}
