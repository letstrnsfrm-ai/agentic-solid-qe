import { test, expect } from '@fixtures/app.fixture';
import { Wave3DataBuilder } from '@data/wave3.builder';

test.use({ storageState: '.auth/standard.json' });

test.describe('OrangeHRM Admin Lookups & Configuration [@smoke @regression]', () => {
  test('Job Titles management view renders heading and Add action @smoke @regression', async ({ adminLookupsPage }) => {
    const data = Wave3DataBuilder.adminLookups();
    await test.step('Open Job Titles management list', async () => {
      await adminLookupsPage.openJobTitles();
    });
    await test.step('Verify Job Titles heading and Add action', async () => {
      await expect(adminLookupsPage.mainHeading).toContainText(data.jobTitlesHeading);
      await expect(adminLookupsPage.addButton).toBeVisible();
    });
  });

  test('Pay Grades management view renders heading and Add action @regression', async ({ adminLookupsPage }) => {
    const data = Wave3DataBuilder.adminLookups();
    await test.step('Open Pay Grades list', async () => {
      await adminLookupsPage.openPayGrades();
    });
    await test.step('Verify Pay Grades heading and Add action', async () => {
      await expect(adminLookupsPage.mainHeading).toContainText(data.payGradesHeading);
      await expect(adminLookupsPage.addButton).toBeVisible();
    });
  });

  test('Employment Status management view renders heading and Add action @regression', async ({ adminLookupsPage }) => {
    const data = Wave3DataBuilder.adminLookups();
    await test.step('Open Employment Status list', async () => {
      await adminLookupsPage.openEmploymentStatus();
    });
    await test.step('Verify Employment Status heading and Add action', async () => {
      await expect(adminLookupsPage.mainHeading).toContainText(data.employmentStatusHeading);
      await expect(adminLookupsPage.addButton).toBeVisible();
    });
  });

  test('Job Categories management view renders heading and Add action @regression', async ({ adminLookupsPage }) => {
    const data = Wave3DataBuilder.adminLookups();
    await test.step('Open Job Categories list', async () => {
      await adminLookupsPage.openJobCategories();
    });
    await test.step('Verify Job Categories heading and Add action', async () => {
      await expect(adminLookupsPage.mainHeading).toContainText(data.jobCategoriesHeading);
      await expect(adminLookupsPage.addButton).toBeVisible();
    });
  });

  test('Work Shifts management view renders heading and Add action @regression', async ({ adminLookupsPage }) => {
    const data = Wave3DataBuilder.adminLookups();
    await test.step('Open Work Shifts list', async () => {
      await adminLookupsPage.openWorkShifts();
    });
    await test.step('Verify Work Shifts heading and Add action', async () => {
      await expect(adminLookupsPage.mainHeading).toContainText(data.workShiftsHeading);
      await expect(adminLookupsPage.addButton).toBeVisible();
    });
  });

  test('Nationalities management view renders heading and table @regression', async ({ adminLookupsPage }) => {
    const data = Wave3DataBuilder.adminLookups();
    await test.step('Open Nationalities list', async () => {
      await adminLookupsPage.openNationalities();
    });
    await test.step('Verify Nationalities heading and table body', async () => {
      await expect(adminLookupsPage.mainHeading).toContainText(data.nationalitiesHeading);
      await expect(adminLookupsPage.tableBody).toBeVisible();
    });
  });
});
