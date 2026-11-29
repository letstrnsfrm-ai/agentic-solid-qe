import type { Locator, Page } from '@playwright/test';
import { TopbarComponent } from '@components/topbar.component';

/**
 * OrangeHRM My Info Module Page Object (SRP: <= 250 lines, zero expect()).
 */
export class MyInfoPage {
  readonly topbar: TopbarComponent;
  readonly sectionHeading: Locator;
  readonly employeeHeaderName: Locator;
  readonly firstNameInput: Locator;
  readonly lastNameInput: Locator;

  constructor(private readonly page: Page) {
    this.topbar = new TopbarComponent(page);
    this.sectionHeading = page.locator('.orangehrm-edit-employee-content h6.orangehrm-main-title').first();
    this.employeeHeaderName = page.locator('.orangehrm-edit-employee-name h6');
    this.firstNameInput = page.getByPlaceholder('First Name');
    this.lastNameInput = page.getByPlaceholder('Last Name');
  }

  tabLink(tabName: string): Locator {
    return pageLocator(this.page, tabName);
  }

  async openPersonalDetails(): Promise<void> {
    await this.page.goto('/web/index.php/pim/viewMyDetails');
  }

  async openTab(tabName: string): Promise<void> {
    await this.tabLink(tabName).click();
  }
}

function pageLocator(page: Page, tabName: string): Locator {
  return page.locator('.orangehrm-tabs').getByRole('link', { name: tabName, exact: true });
}
