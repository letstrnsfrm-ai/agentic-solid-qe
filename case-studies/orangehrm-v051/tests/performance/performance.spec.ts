import { test, expect } from '@fixtures/app.fixture';
import { Wave3DataBuilder } from '@data/wave3.builder';

test.use({ storageState: '.auth/standard.json' });

test.describe('OrangeHRM Performance Module [@smoke @regression]', () => {
  test('Manage Performance Reviews view renders filter and Search controls @p0 @smoke', async ({ performancePage }) => {
    const data = Wave3DataBuilder.performance();
    await test.step('Open Manage Performance Reviews view', async () => {
      await performancePage.openManageReviews();
    });
    await test.step('Verify Performance topbar, heading, and Search action', async () => {
      await expect(performancePage.topbar.pageTitleHeading).toContainText(data.topbarTitle);
      await expect(performancePage.filterHeading).toContainText(data.manageReviewsHeading);
      await expect(performancePage.searchButton).toBeVisible();
    });
  });

  test('My Reviews view renders My Reviews heading @regression', async ({ performancePage }) => {
    const data = Wave3DataBuilder.performance();
    await test.step('Open My Reviews view', async () => {
      await performancePage.openMyReviews();
    });
    await test.step('Verify My Reviews heading is visible', async () => {
      await expect(performancePage.mainHeading).toContainText(data.myReviewsHeading);
    });
  });

  test('Employee Performance Trackers view renders filter heading and Search @regression', async ({
    performancePage,
  }) => {
    const data = Wave3DataBuilder.performance();
    await test.step('Open Employee Performance Trackers view', async () => {
      await performancePage.openEmployeeTrackers();
    });
    await test.step('Verify Employee Performance Trackers heading and Search', async () => {
      await expect(performancePage.filterHeading).toContainText(data.employeeTrackersHeading);
      await expect(performancePage.searchButton).toBeVisible();
    });
  });

  test('Configure KPIs view renders KPI filter heading and Add action @regression', async ({ performancePage }) => {
    const data = Wave3DataBuilder.performance();
    await test.step('Open Configure KPIs view', async () => {
      await performancePage.openKpis();
    });
    await test.step('Verify KPIs heading and Add action', async () => {
      await expect(performancePage.filterHeading).toContainText(data.kpisHeading);
      await expect(performancePage.addButton).toBeVisible();
    });
  });

  test('Configure Trackers view renders Performance Trackers heading and Add action @regression', async ({
    performancePage,
  }) => {
    const data = Wave3DataBuilder.performance();
    await test.step('Open Configure Performance Trackers view', async () => {
      await performancePage.openTrackers();
    });
    await test.step('Verify Performance Trackers heading and Add action', async () => {
      await expect(performancePage.filterHeading).toContainText(data.trackersHeading);
      await expect(performancePage.addButton).toBeVisible();
    });
  });
});
