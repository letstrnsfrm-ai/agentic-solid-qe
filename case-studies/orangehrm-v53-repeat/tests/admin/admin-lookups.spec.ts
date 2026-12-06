import { test, expect } from '@fixtures/app.fixture';
import type { AdminPage } from '@pages/admin.page';
import type { DashboardPage } from '@pages/dashboard.page';
import type { SideNav } from '@components/side-nav.component';

// Shared public demo + shared 1.5-CPU VM under parallel-agent load: page
// loads regularly exceed the config's 10 s action / 15 s navigation
// budgets. File-scoped budgets only — assertions are unchanged.
test.use({ actionTimeout: 30000, navigationTimeout: 60000 });

async function openAdmin(dashboardPage: DashboardPage, sideNav: SideNav, adminPage: AdminPage): Promise<void> {
  await dashboardPage.open();
  await sideNav.goTo('Admin');
  await expect(adminPage.systemUsersHeading).toBeVisible();
}

test.describe('Admin — lookup pages @regression', () => {
  test.describe.configure({ timeout: 180000 });
  test('Job Titles page loads with a non-empty list @regression', async ({ page, dashboardPage, sideNav, adminPage }) => {
    await test.step('Open Job Titles from the Job menu', async () => {
      await openAdmin(dashboardPage, sideNav, adminPage);
      await adminPage.openJobTitles();
      await expect(adminPage.jobTitlesHeading).toBeVisible();
      await expect(page).toHaveURL(/admin\/viewJobTitleList/);
    });
    await test.step('Job Titles list is non-empty', async () => {
      await expect(adminPage.recordCount).toContainText(/\(\d+\) Records Found/);
      await expect(adminPage.lookupRows.first()).toBeVisible();
    });
  });

  test('Organization Locations page loads @regression', async ({ page, dashboardPage, sideNav, adminPage }) => {
    await test.step('Open Locations from the Organization menu', async () => {
      await openAdmin(dashboardPage, sideNav, adminPage);
      await adminPage.openLocations();
      await expect(adminPage.locationsHeading).toBeVisible();
      await expect(page).toHaveURL(/admin\/viewLocations/);
    });
    await test.step('Locations list is non-empty', async () => {
      await expect(adminPage.recordCount).toContainText(/\(\d+\) Records Found/);
      await expect(adminPage.lookupRows.first()).toBeVisible();
    });
  });

  test('Qualifications Skills page loads @regression', async ({ page, dashboardPage, sideNav, adminPage }) => {
    await test.step('Open Skills from the Qualifications menu', async () => {
      await openAdmin(dashboardPage, sideNav, adminPage);
      await adminPage.openSkills();
      await expect(adminPage.skillsHeading).toBeVisible();
      await expect(page).toHaveURL(/admin\/viewSkills/);
    });
    await test.step('Skills list is non-empty', async () => {
      await expect(adminPage.recordCount).toContainText(/\(\d+\) Records Found/);
      await expect(adminPage.lookupRows.first()).toBeVisible();
    });
  });

  test('Nationalities page loads @regression', async ({ page, dashboardPage, sideNav, adminPage }) => {
    await test.step('Open Nationalities', async () => {
      await openAdmin(dashboardPage, sideNav, adminPage);
      await adminPage.openNationalities();
      await expect(adminPage.nationalitiesHeading).toBeVisible();
      await expect(page).toHaveURL(/admin\/nationality/);
    });
    await test.step('Nationalities list is non-empty', async () => {
      await expect(adminPage.recordCount).toContainText(/\(\d+\) Records Found/);
      await expect(adminPage.lookupRows.first()).toBeVisible();
    });
  });

  test('Nationalities pagination page 2 changes the listed rows @regression', async ({ dashboardPage, sideNav, adminPage }) => {
    let pageOneFirstRow = '';
    await test.step('Open Nationalities and note the first row on page 1', async () => {
      await openAdmin(dashboardPage, sideNav, adminPage);
      await adminPage.openNationalities();
      await expect(adminPage.nationalitiesHeading).toBeVisible();
      await expect(adminPage.firstLookupRow).toBeVisible();
      pageOneFirstRow = (await adminPage.firstLookupRow.textContent())?.trim() ?? '';
      expect(pageOneFirstRow.length).toBeGreaterThan(0);
    });
    await test.step('Go to page 2', async () => {
      await adminPage.goToPage('2');
      expect(await adminPage.selectedPageNumber()).toBe('2');
    });
    await test.step('Page 2 shows different rows', async () => {
      await expect(adminPage.firstLookupRow).toBeVisible();
      const pageTwoFirstRow = await adminPage.firstLookupRowText();
      expect(pageTwoFirstRow.length).toBeGreaterThan(0);
      expect(pageTwoFirstRow).not.toBe(pageOneFirstRow);
    });
  });
});
