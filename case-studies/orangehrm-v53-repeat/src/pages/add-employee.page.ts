import type { Locator, Page } from '@playwright/test';
import type { EmployeeData } from '@data/employee.builder';

/**
 * Add Employee page orchestrator, plus the Personal Details tab strip the
 * app lands on after a successful save. Locators and actions only.
 */
export class AddEmployeePage {
  readonly firstNameInput: Locator;
  readonly middleNameInput: Locator;
  readonly lastNameInput: Locator;
  readonly employeeIdInput: Locator;
  readonly saveButton: Locator;
  readonly successToast: Locator;
  readonly validationMessages: Locator;
  readonly firstNameError: Locator;
  readonly lastNameError: Locator;
  readonly detailsTabs: Locator;

  constructor(private readonly page: Page) {
    this.firstNameInput = page.locator('input[name="firstName"]');
    this.middleNameInput = page.locator('input[name="middleName"]');
    this.lastNameInput = page.locator('input[name="lastName"]');
    this.employeeIdInput = page.locator('.oxd-input-group', { hasText: 'Employee Id' }).locator('input');
    this.saveButton = page.locator('button[type="submit"]', { hasText: 'Save' });
    this.successToast = page.locator('.oxd-toast-content-text', { hasText: 'Successfully Saved' });
    this.validationMessages = page.locator('.oxd-input-field-error-message');
    // Field-specific errors: the error span lives in the nearest
    // .oxd-input-group ancestor of the input (the outer "Employee Full
    // Name" group contains both name errors, so a plain :has() would
    // match both). The employee-id error can also appear transiently
    // when its async auto-value has not landed, so the validation test
    // asserts these two fields, not the total count.
    const fieldError = (inputName: string) =>
      page.locator(
        `//input[@name="${inputName}"]/ancestor::div[contains(@class, "oxd-input-group")][1]//span[contains(@class, "oxd-input-field-error-message")]`,
      );
    this.firstNameError = fieldError('firstName');
    this.lastNameError = fieldError('lastName');
    this.detailsTabs = page.locator('.orangehrm-tabs-item');
  }

  async open(): Promise<void> {
    // The shared demo is slow under concurrent load; a 60s navigation
    // budget timed out once in the PIM batch (5 Dec 2026) on this page.
    await this.page.goto('/web/index.php/pim/addEmployee', { timeout: 120000 });
  }

  async createEmployee(employee: EmployeeData): Promise<void> {
    await this.firstNameInput.fill(employee.firstName);
    await this.middleNameInput.fill(employee.middleName);
    await this.lastNameInput.fill(employee.lastName);
    // The auto-generated id is fetched asynchronously after the form loads;
    // wait for it to land before overwriting, or the fetch can clobber the
    // unique id with the shared auto value (parallel creates then collide).
    const idHandle = await this.employeeIdInput.elementHandle();
    if (idHandle) {
      await this.page.waitForFunction((el: SVGElement | HTMLElement) => (el as HTMLInputElement).value !== '', idHandle, { timeout: 30000 });
    }
    await this.employeeIdInput.fill(employee.employeeId);
    await this.saveButton.click();
  }

  detailsTab(name: string): Locator {
    return this.detailsTabs.filter({ hasText: name });
  }
}
