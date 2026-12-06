import { test, expect } from '@fixtures/app.fixture';
import { uniqueSuffix } from '@shared/unique';

// See My Info spec: shared-demo slowness under concurrent load needs
// headroom above the 30s default test timeout. Assertion and
// action/navigation timeouts are unchanged.
test.describe.configure({ timeout: 120000 });

test.describe('My Info @smoke', () => {
  test('Personal Details load for the Admin persona @p0', async ({ dashboardPage, myInfoPage }) => {
    // The shared demo renames the persona without warning ("John Doe" at
    // 10:00, "manda user" at 10:15 on 5 Dec 2026) and once emptied all
    // three name fields while the menu still showed a name — so the
    // expected name is read live from the user menu, never hardcoded,
    // and matched against the My Info fields.
    let menuName = '';
    await test.step('Read the current persona name from the user menu', async () => {
      await dashboardPage.open();
      menuName = await dashboardPage.personaName();
      expect(menuName.length).toBeGreaterThan(0);
    });
    await test.step('Open My Info from the side navigation', async () => {
      await myInfoPage.open();
    });
    await test.step('Personal Details show the Admin persona', async () => {
      await expect(myInfoPage.heading).toBeVisible();
      const tokens = menuName.split(/\s+/).filter(Boolean);
      await expect(myInfoPage.firstNameInput).toHaveValue(tokens[0]);
      if (tokens.length > 1) {
        await expect(myInfoPage.lastNameInput).toHaveValue(tokens[tokens.length - 1]);
      }
    });
  });

  test('Contact Details tab loads @smoke', async ({ dashboardPage, sideNav, myInfoPage }) => {
    await test.step('Open My Info', async () => {
      await dashboardPage.open();
      await sideNav.goTo('My Info');
    });
    await test.step('Open the Contact Details tab', async () => {
      await myInfoPage.openTab('Contact Details');
    });
    await test.step('Contact Details sections are shown', async () => {
      await expect(myInfoPage.sectionHeading('Contact Details')).toBeVisible();
      await expect(myInfoPage.sectionHeading('Address')).toBeVisible();
      await expect(myInfoPage.sectionHeading('Telephone')).toBeVisible();
      await expect(myInfoPage.sectionHeading('Email')).toBeVisible();
    });
  });

  test('Emergency Contacts tab loads @smoke', async ({ page, dashboardPage, sideNav, myInfoPage }) => {
    await test.step('Open My Info', async () => {
      await dashboardPage.open();
      await sideNav.goTo('My Info');
    });
    await test.step('Open the Emergency Contacts tab', async () => {
      await myInfoPage.openTab('Emergency Contacts');
    });
    await test.step('Assigned Emergency Contacts section is shown', async () => {
      await expect(page.getByText('Assigned Emergency Contacts')).toBeVisible();
      await expect(page.locator('button[type="button"]', { hasText: 'Add' }).first()).toBeVisible();
    });
  });

  test('Dependents tab loads @smoke', async ({ page, dashboardPage, sideNav, myInfoPage }) => {
    await test.step('Open My Info', async () => {
      await dashboardPage.open();
      await sideNav.goTo('My Info');
    });
    await test.step('Open the Dependents tab', async () => {
      await myInfoPage.openTab('Dependents');
    });
    await test.step('Assigned Dependents section is shown', async () => {
      await expect(page.getByText('Assigned Dependents')).toBeVisible();
      await expect(page.locator('button[type="button"]', { hasText: 'Add' }).first()).toBeVisible();
    });
  });

  test('Job tab loads @smoke', async ({ page, dashboardPage, sideNav, myInfoPage }) => {
    await test.step('Open My Info', async () => {
      await dashboardPage.open();
      await sideNav.goTo('My Info');
    });
    await test.step('Open the Job tab', async () => {
      await myInfoPage.openTab('Job');
    });
    await test.step('Job Details are shown', async () => {
      await expect(myInfoPage.sectionHeading('Job Details')).toBeVisible();
      await expect(page.getByText('Job Title', { exact: true })).toBeVisible();
      await expect(page.getByText('Employment Status', { exact: true })).toBeVisible();
    });
  });

  test('Qualifications tab loads @regression', async ({ dashboardPage, sideNav, myInfoPage }) => {
    await test.step('Open My Info', async () => {
      await dashboardPage.open();
      await sideNav.goTo('My Info');
    });
    await test.step('Open the Qualifications tab', async () => {
      await myInfoPage.openTab('Qualifications');
    });
    await test.step('Qualifications sections are shown', async () => {
      await expect(myInfoPage.sectionHeading('Qualifications')).toBeVisible();
      for (const section of ['Work Experience', 'Education', 'Skills', 'Languages', 'License']) {
        await expect(myInfoPage.sectionHeading(section)).toBeVisible();
      }
    });
  });

  test('save a harmless middle-name edit and revert it in the same test @regression', async ({ dashboardPage, sideNav, myInfoPage }) => {
    // NOTE — learn safety tension (v0.53.0): the observe-only safety
    // policy protects the Admin persona record, and this test deliberately
    // mutates it. It stays because the change is reverted in the same
    // test (try/finally) and no value is left on the server — the policy
    // has no bridge into the Playwright suite, so the revert discipline
    // is the enforcement here.
    const tempName = `Tmp${uniqueSuffix()}`;
    let originalName = '';
    let savedTemp = false;
    await test.step('Open My Info and read the current middle name', async () => {
      await dashboardPage.open();
      await sideNav.goTo('My Info');
      await expect(myInfoPage.heading).toBeVisible();
      originalName = await myInfoPage.middleName();
    });
    try {
      await test.step('Save a harmless temporary middle name', async () => {
        await myInfoPage.setMiddleName(tempName);
        await myInfoPage.savePersonalDetails();
        // The temp value may now be on the server: from here on the
        // original must be restored even if a check below fails.
        savedTemp = true;
        await expect(myInfoPage.toast).toContainText('Successfully Updated');
        await expect(myInfoPage.middleNameInput).toHaveValue(tempName, { timeout: 20000 });
      });
    } finally {
      if (savedTemp) {
        await test.step('Revert to the original middle name', async () => {
          await myInfoPage.setMiddleName(originalName);
          await myInfoPage.savePersonalDetails();
          await expect(myInfoPage.toast).toContainText('Successfully Updated');
          await expect(myInfoPage.middleNameInput).toHaveValue(originalName, { timeout: 20000 });
        });
      }
    }
  });

  test('Attachments section is visible on Personal Details @regression', async ({ dashboardPage, sideNav, myInfoPage }) => {
    await test.step('Open My Info', async () => {
      await dashboardPage.open();
      await sideNav.goTo('My Info');
    });
    await test.step('Attachments section is shown', async () => {
      await expect(myInfoPage.attachmentsHeading).toBeVisible();
      await expect(myInfoPage.attachmentsAddButton).toBeVisible();
      await expect(myInfoPage.attachmentsCount).toBeVisible();
    });
  });
});
