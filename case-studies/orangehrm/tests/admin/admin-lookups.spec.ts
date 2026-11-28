import { test, expect } from '@fixtures/app.fixture';
import type { Page } from '@playwright/test';
import { AdminPage } from '@pages/admin.page';
import { DashboardPage } from '@pages/dashboard.page';
import { SideNav } from '@components/side-nav.component';

// Shared public demo + shared 1.5-CPU VM under parallel-agent load: page
// loads regularly exceed the config's 10 s action / 15 s navigation
// budgets. File-scoped budgets only — assertions are unchanged.
test.use({ actionTimeout: 30000, navigationTimeout: 60000 });

async function openAdmin(page: Page): Promise<AdminPage> {
  const dashboard = new DashboardPage(page);
  const nav = new SideNav(page);
  await dashboard.open();
  await nav.goTo('Admin');
  return new AdminPage(page);
}

test.describe('Admin — lookup pages @regression', () => {
  test.describe.configure({ timeout: 180000 });
  test('Job Titles page loads with a non-empty list @regression', async ({ page }) => {
    const admin = await openAdmin(page);
    await test.step('Open Job Titles from the Job menu', async () => {
      await admin.openJobTitles();
      await expect(admin.jobTitlesHeading).toBeVisible();
      await expect(page).toHaveURL(/admin\/viewJobTitleList/);
    });
    await test.step('Job Titles list is non-empty', async () => {
      await expect(admin.recordCount).toContainText(/\(\d+\) Records Found/);
      await expect(admin.lookupRows.first()).toBeVisible();
    });
  });

  test('Organization Locations page loads @regression', async ({ page }) => {
    const admin = await openAdmin(page);
    await test.step('Open Locations from the Organization menu', async () => {
      await admin.openLocations();
      await expect(admin.locationsHeading).toBeVisible();
      await expect(page).toHaveURL(/admin\/viewLocations/);
    });
    await test.step('Locations list is non-empty', async () => {
      await expect(admin.recordCount).toContainText(/\(\d+\) Records Found/);
      await expect(admin.lookupRows.first()).toBeVisible();
    });
  });

  test('Qualifications Skills page loads @regression', async ({ page }) => {
    const admin = await openAdmin(page);
    await test.step('Open Skills from the Qualifications menu', async () => {
      await admin.openSkills();
      await expect(admin.skillsHeading).toBeVisible();
      await expect(page).toHaveURL(/admin\/viewSkills/);
    });
    await test.step('Skills list is non-empty', async () => {
      await expect(admin.recordCount).toContainText(/\(\d+\) Records Found/);
      await expect(admin.lookupRows.first()).toBeVisible();
    });
  });

  test('Nationalities page loads @regression', async ({ page }) => {
    const admin = await openAdmin(page);
    await test.step('Open Nationalities', async () => {
      await admin.openNationalities();
      await expect(admin.nationalitiesHeading).toBeVisible();
      await expect(page).toHaveURL(/admin\/nationality/);
    });
    await test.step('Nationalities list is non-empty', async () => {
      await expect(admin.recordCount).toContainText(/\(\d+\) Records Found/);
      await expect(admin.lookupRows.first()).toBeVisible();
    });
  });

  test('Nationalities pagination page 2 changes the listed rows @regression', async ({ page }) => {
    const admin = await openAdmin(page);
    let pageOneFirstRow = '';
    await test.step('Open Nationalities and note the first row on page 1', async () => {
      await admin.openNationalities();
      await expect(admin.nationalitiesHeading).toBeVisible();
      await expect(admin.firstLookupRow).toBeVisible();
      pageOneFirstRow = (await admin.firstLookupRow.textContent())?.trim() ?? '';
      expect(pageOneFirstRow.length).toBeGreaterThan(0);
    });
    await test.step('Go to page 2', async () => {
      await admin.goToPage('2');
      expect(await admin.selectedPageNumber()).toBe('2');
    });
    await test.step('Page 2 shows different rows', async () => {
      await expect(admin.firstLookupRow).toBeVisible();
      const pageTwoFirstRow = await admin.firstLookupRowText();
      expect(pageTwoFirstRow.length).toBeGreaterThan(0);
      expect(pageTwoFirstRow).not.toBe(pageOneFirstRow);
    });
  });
});
