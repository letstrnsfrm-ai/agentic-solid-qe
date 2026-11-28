import { test, expect } from '@fixtures/app.fixture';
import { EmployeeBuilder } from '@data/employee.builder';

test.describe('Performance @smoke', () => {
  // See My Info spec: shared-demo slowness under concurrent load needs
  // headroom above the 30s default test timeout. Assertion and
  // action/navigation timeouts are unchanged.
  test.setTimeout(120_000);

  test('Manage Reviews search page loads @p0', async ({ dashboardPage: dashboard, sideNav: nav, performancePage: performance }) => {
    await test.step('Open Performance from the side navigation', async () => {
      await dashboard.open();
      await nav.goTo('Performance');
    });
    await test.step('Manage Reviews search form is shown', async () => {
      await expect(performance.manageReviewsHeading).toBeVisible();
      await expect(performance.employeeInput).toBeVisible();
      await expect(performance.searchButton).toBeVisible();
      await expect(performance.resetButton).toBeVisible();
    });
  });

  test('search Manage Reviews with an employee filter @smoke', async ({
    dashboardPage: dashboard,
    sideNav: nav,
    performancePage: performance,
    orangeHrmSeeder,
  }) => {
    const liveEmployee = await orangeHrmSeeder.seed();
    test.skip(!liveEmployee.fullName, 'No live employees returned by PIM API on shared demo');
    await test.step('Open Performance', async () => {
      await dashboard.open();
      await nav.goTo('Performance');
    });
    await test.step('Filter by live employee from API and search', async () => {
      await performance.searchByEmployee(liveEmployee.firstName, liveEmployee.fullName);
      await performance.search();
    });
    await test.step('Search runs with the employee filter applied', async () => {
      expect(await performance.employeeFilterValue()).toBe(liveEmployee.fullName);
      // Live demo state (28 Nov 2026): the demo holds zero performance
      // reviews, so every filtered search ends here. The assertion is the
      // search completing with a definitive empty result, not records.
      await expect(performance.noRecords.first()).toBeVisible();
    });
  });

  test('My Trackers page loads @smoke', async ({ dashboardPage: dashboard, sideNav: nav, performancePage: performance }) => {
    await test.step('Open Performance', async () => {
      await dashboard.open();
      await nav.goTo('Performance');
    });
    await test.step('Open My Trackers', async () => {
      await performance.openMyTrackers();
    });
    await test.step('My Performance Trackers list is shown', async () => {
      await expect(performance.subHeading('My Performance Trackers')).toBeVisible();
      await expect(performance.recordCount.first()).toBeVisible();
    });
  });

  test('Employee Trackers page loads @smoke', async ({ dashboardPage: dashboard, sideNav: nav, performancePage: performance }) => {
    await test.step('Open Performance', async () => {
      await dashboard.open();
      await nav.goTo('Performance');
    });
    await test.step('Open Employee Trackers', async () => {
      await performance.openEmployeeTrackers();
    });
    await test.step('Employee Performance Trackers list is shown', async () => {
      await expect(performance.subHeading('Employee Performance Trackers')).toBeVisible();
      await expect(performance.employeeInput).toBeVisible();
      await expect(performance.recordCount.first()).toBeVisible();
    });
  });

  test('Configure menu opens the KPIs page @regression', async ({ page, dashboardPage: dashboard, sideNav: nav, performancePage: performance }) => {
    await test.step('Open Performance', async () => {
      await dashboard.open();
      await nav.goTo('Performance');
    });
    await test.step('Open Configure → KPIs', async () => {
      await performance.openKpis();
    });
    await test.step('Key Performance Indicators page is shown', async () => {
      await expect(performance.subHeading('Key Performance Indicators for Job Title')).toBeVisible();
      await expect(page).toHaveURL(/performance\/searchKpi/);
      await expect(performance.recordCount.first()).toBeVisible();
    });
  });

  test('search with no-match criteria shows No Records Found @regression', async ({ page, dashboardPage: dashboard, sideNav: nav, performancePage: performance }) => {
    const missingEmployee = EmployeeBuilder.newEmployee();
    await test.step('Open Performance', async () => {
      await dashboard.open();
      await nav.goTo('Performance');
    });
    await test.step('Search with a non-existent unique employee name', async () => {
      await performance.employeeInput.fill(`${missingEmployee.firstName} ${missingEmployee.lastName}`);
      await page.keyboard.press('Escape');
      await performance.search();
    });
    await test.step('No Records Found is shown', async () => {
      await expect(performance.noRecords.first()).toBeVisible();
    });
  });
});
