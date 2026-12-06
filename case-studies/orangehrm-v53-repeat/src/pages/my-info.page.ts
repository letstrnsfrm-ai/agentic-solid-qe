import type { Locator, Page } from '@playwright/test';

/**
 * My Info page orchestrator (PIM personal details for the logged-in Admin
 * persona). Locators and navigation/actions only — no assertions. Tabs are
 * real links; the Personal Details form is the only form on the page, so
 * its Save button is scoped to it.
 *
 * Probed 5 Dec 2026: the persona's My Info fields were all empty at
 * ~10:00 (menu name "John Doe") and populated again by ~10:15 (menu name
 * "manda user", first=manda, middle=akhil, last=user). Specs therefore
 * read the live values instead of asserting any fixed name.
 */
export class MyInfoPage {
  readonly heading: Locator;
  readonly firstNameInput: Locator;
  readonly middleNameInput: Locator;
  readonly lastNameInput: Locator;
  readonly saveButton: Locator;
  readonly toast: Locator;
  readonly attachmentsHeading: Locator;
  readonly attachmentsAddButton: Locator;
  readonly attachmentsCount: Locator;

  constructor(private readonly page: Page) {
    this.heading = page.locator('h6.oxd-text', { hasText: 'Personal Details' });
    this.firstNameInput = page.locator('input[name="firstName"]');
    this.middleNameInput = page.locator('input[name="middleName"]');
    this.lastNameInput = page.locator('input[name="lastName"]');
    const personalDetailsForm = page.locator('form', { has: this.firstNameInput });
    this.saveButton = personalDetailsForm.locator('button[type="submit"]');
    this.toast = page.locator('.oxd-toast');
    this.attachmentsHeading = page.locator('h6.oxd-text', { hasText: 'Attachments' });
    this.attachmentsAddButton = page.locator('button[type="button"]', { hasText: 'Add' }).first();
    this.attachmentsCount = page.getByText(/\(\d+\) Record(s)? Found/);
  }

  async open(): Promise<void> {
    await this.page.goto('/web/index.php/pim/viewMyDetails', { timeout: 60000 });
    await this.firstNameInput.waitFor({ state: 'visible', timeout: 30000 });
  }

  /** A My Info tab (Contact Details, Emergency Contacts, ...). */
  tab(name: string): Locator {
    return this.page.locator('.orangehrm-tabs-item', { hasText: name });
  }

  async openTab(name: string): Promise<void> {
    await this.tab(name).click();
  }

  /** An h6 section heading on the current tab (Job Details, Qualifications, ...). */
  sectionHeading(name: string): Locator {
    return this.page.locator('h6.oxd-text', { hasText: name });
  }

  async middleName(): Promise<string> {
    return this.middleNameInput.inputValue();
  }

  async setMiddleName(value: string): Promise<void> {
    // The demo refetches personal details after load; under load that
    // refetch can land after the fill and wipe it before Save. Fill and
    // verify up to 3 times; only return once the value has stuck in the
    // input. If it never sticks, fail loudly — do not save a wiped value.
    for (let attempt = 0; attempt < 3; attempt++) {
      await this.middleNameInput.fill(value);
      try {
        await this.page.waitForFunction(
          ([element, expected]) => (element as HTMLInputElement).value === expected,
          [await this.middleNameInput.elementHandle(), value],
          { timeout: 10000 },
        );
        return;
      } catch {
        // Wiped by a refetch — fill again.
      }
    }
    throw new Error(`Middle name did not stick after 3 attempts (expected "${value}")`);
  }

  async savePersonalDetails(): Promise<void> {
    await this.saveButton.click();
  }
}
