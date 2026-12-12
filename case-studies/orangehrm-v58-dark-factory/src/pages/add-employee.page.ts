import type { Page } from '@playwright/test';
import type { EmployeeData } from '@data/employee.builder';

export class AddEmployeePage {
  constructor(private readonly page: Page) {}

  async goto(): Promise<void> {
    await this.page.goto('/web/index.php/pim/addEmployee');
    await this.page.locator('input[name="firstName"]').waitFor({ state: 'visible', timeout: 20_000 });
  }

  async fieldLabels(): Promise<string[]> {
    const labels = this.page.locator('.oxd-input-group label');
    await labels.first().waitFor({ state: 'visible', timeout: 15_000 });
    return (await labels.allTextContents()).map((t) => t.trim()).filter(Boolean);
  }

  async attemptEmptySave(): Promise<string[]> {
    await this.page.getByRole('button', { name: 'Save' }).click();
    const msgs = this.page.locator('.oxd-input-field-error-message');
    await msgs.first().waitFor({ state: 'visible', timeout: 15_000 });
    return (await msgs.allTextContents()).map((t) => t.trim()).filter(Boolean);
  }

  /** Creates the employee and waits for the personal-details page of the new record. */
  async createEmployee(data: EmployeeData): Promise<void> {
    await this.page.locator('input[name="firstName"]').fill(data.firstName);
    await this.page.locator('input[name="middleName"]').fill(data.middleName);
    await this.page.locator('input[name="lastName"]').fill(data.lastName);
    const idGroup = this.page.locator('.oxd-input-group', { hasText: 'Employee Id' }).first();
    await idGroup.locator('input').fill(data.employeeId);
    await this.page.getByRole('button', { name: 'Save' }).click();
    await this.page.waitForURL(/viewPersonalDetails/, { timeout: 30_000 });
    await this.page.locator('input[name="firstName"]').waitFor({ state: 'visible', timeout: 20_000 });
  }

  async firstNameValue(): Promise<string> {
    const input = this.page.locator('input[name="firstName"]');
    await input.waitFor({ state: 'visible', timeout: 20_000 });
    const deadline = Date.now() + 15_000;
    let value = '';
    while (Date.now() < deadline) {
      value = await input.inputValue();
      if (value) break;
      await this.page.waitForFunction(
        (ms: number) => new Promise((resolve) => setTimeout(resolve, ms)),
        300,
      );
    }
    return value;
  }

  async employeeIdValue(): Promise<string> {
    const group = this.page.locator('.oxd-input-group', { hasText: 'Employee Id' }).first();
    const input = group.locator('input').first();
    await input.waitFor({ state: 'visible', timeout: 20_000 });
    return input.inputValue();
  }

  async detailsTabNames(): Promise<string[]> {
    const tabs = this.page.locator('.orangehrm-tabs-item');
    await tabs.first().waitFor({ state: 'visible', timeout: 20_000 });
    return (await tabs.allTextContents()).map((t) => t.trim()).filter(Boolean);
  }
}
