import { test, expect } from '@fixtures/app.fixture';
import { DashboardPage } from '@pages/dashboard.page';
import { MyInfoPage } from '@pages/my-info.page';
import { SideNav } from '@components/side-nav.component';
import { uniqueSuffix } from '@shared/unique';

test.describe('My Info @smoke', () => {
  // The shared demo answers in ~20-30s per test under concurrent load
  // (batch 1 ran in 1.6 min when the demo was quiet); the 30s default test
  // timeout kills healthy slow tests, so allow headroom. Assertion and
  // action/navigation timeouts are unchanged.
  test.setTimeout(120_000);

  test('Personal Details load for the Admin persona (John Doe) @p0', async ({ page }) => {
    const dashboard = new DashboardPage(page);
    const nav = new SideNav(page);
    const myInfo = new MyInfoPage(page);
    await test.step('Open My Info from the side navigation', async () => {
      await dashboard.open();
      await nav.goTo('My Info');
    });
    await test.step('Personal Details show the Admin persona', async () => {
      await expect(myInfo.heading).toBeVisible();
      await expect(myInfo.firstNameInput).toHaveValue('John');
      await expect(myInfo.lastNameInput).toHaveValue('Doe');
    });
  });

  test('Contact Details tab loads @smoke', async ({ page }) => {
    const dashboard = new DashboardPage(page);
    const nav = new SideNav(page);
    const myInfo = new MyInfoPage(page);
    await test.step('Open My Info', async () => {
      await dashboard.open();
      await nav.goTo('My Info');
    });
    await test.step('Open the Contact Details tab', async () => {
      await myInfo.openTab('Contact Details');
    });
    await test.step('Contact Details sections are shown', async () => {
      await expect(myInfo.sectionHeading('Contact Details')).toBeVisible();
      await expect(myInfo.sectionHeading('Address')).toBeVisible();
      await expect(myInfo.sectionHeading('Telephone')).toBeVisible();
      await expect(myInfo.sectionHeading('Email')).toBeVisible();
    });
  });

  test('Emergency Contacts tab loads @smoke', async ({ page }) => {
    const dashboard = new DashboardPage(page);
    const nav = new SideNav(page);
    const myInfo = new MyInfoPage(page);
    await test.step('Open My Info', async () => {
      await dashboard.open();
      await nav.goTo('My Info');
    });
    await test.step('Open the Emergency Contacts tab', async () => {
      await myInfo.openTab('Emergency Contacts');
    });
    await test.step('Assigned Emergency Contacts section is shown', async () => {
      await expect(page.getByText('Assigned Emergency Contacts')).toBeVisible();
      await expect(page.locator('button[type="button"]', { hasText: 'Add' }).first()).toBeVisible();
    });
  });

  test('Dependents tab loads @smoke', async ({ page }) => {
    const dashboard = new DashboardPage(page);
    const nav = new SideNav(page);
    const myInfo = new MyInfoPage(page);
    await test.step('Open My Info', async () => {
      await dashboard.open();
      await nav.goTo('My Info');
    });
    await test.step('Open the Dependents tab', async () => {
      await myInfo.openTab('Dependents');
    });
    await test.step('Assigned Dependents section is shown', async () => {
      await expect(page.getByText('Assigned Dependents')).toBeVisible();
      await expect(page.locator('button[type="button"]', { hasText: 'Add' }).first()).toBeVisible();
    });
  });

  test('Job tab loads @smoke', async ({ page }) => {
    const dashboard = new DashboardPage(page);
    const nav = new SideNav(page);
    const myInfo = new MyInfoPage(page);
    await test.step('Open My Info', async () => {
      await dashboard.open();
      await nav.goTo('My Info');
    });
    await test.step('Open the Job tab', async () => {
      await myInfo.openTab('Job');
    });
    await test.step('Job Details are shown', async () => {
      await expect(myInfo.sectionHeading('Job Details')).toBeVisible();
      await expect(page.getByText('Job Title', { exact: true })).toBeVisible();
      await expect(page.getByText('Employment Status', { exact: true })).toBeVisible();
    });
  });

  test('Qualifications tab loads @regression', async ({ page }) => {
    const dashboard = new DashboardPage(page);
    const nav = new SideNav(page);
    const myInfo = new MyInfoPage(page);
    await test.step('Open My Info', async () => {
      await dashboard.open();
      await nav.goTo('My Info');
    });
    await test.step('Open the Qualifications tab', async () => {
      await myInfo.openTab('Qualifications');
    });
    await test.step('Qualifications sections are shown', async () => {
      await expect(myInfo.sectionHeading('Qualifications')).toBeVisible();
      for (const section of ['Work Experience', 'Education', 'Skills', 'Languages', 'License']) {
        await expect(myInfo.sectionHeading(section)).toBeVisible();
      }
    });
  });

  test('save a harmless middle-name edit and revert it in the same test @regression', async ({ page }) => {
    const dashboard = new DashboardPage(page);
    const nav = new SideNav(page);
    const myInfo = new MyInfoPage(page);
    const tempName = `Tmp${uniqueSuffix()}`;
    let originalName = '';
    let savedTemp = false;
    await test.step('Open My Info and read the current middle name', async () => {
      await dashboard.open();
      await nav.goTo('My Info');
      await expect(myInfo.heading).toBeVisible();
      originalName = await myInfo.middleName();
    });
    try {
      await test.step('Save a harmless temporary middle name', async () => {
        await myInfo.setMiddleName(tempName);
        await myInfo.savePersonalDetails();
        // The temp value may now be on the server: from here on the
        // original must be restored even if a check below fails.
        savedTemp = true;
        await expect(myInfo.toast).toContainText('Successfully Updated');
        await expect(myInfo.middleNameInput).toHaveValue(tempName, { timeout: 20000 });
      });
    } finally {
      if (savedTemp) {
        await test.step('Revert to the original middle name', async () => {
          await myInfo.setMiddleName(originalName);
          await myInfo.savePersonalDetails();
          await expect(myInfo.toast).toContainText('Successfully Updated');
          await expect(myInfo.middleNameInput).toHaveValue(originalName, { timeout: 20000 });
        });
      }
    }
  });

  test('Attachments section is visible on Personal Details @regression', async ({ page }) => {
    const dashboard = new DashboardPage(page);
    const nav = new SideNav(page);
    const myInfo = new MyInfoPage(page);
    await test.step('Open My Info', async () => {
      await dashboard.open();
      await nav.goTo('My Info');
    });
    await test.step('Attachments section is shown', async () => {
      await expect(myInfo.attachmentsHeading).toBeVisible();
      await expect(myInfo.attachmentsAddButton).toBeVisible();
      await expect(myInfo.attachmentsCount).toBeVisible();
    });
  });
});
