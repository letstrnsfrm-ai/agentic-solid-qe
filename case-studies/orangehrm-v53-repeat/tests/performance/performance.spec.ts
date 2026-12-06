import { test, expect } from '@fixtures/app.fixture';
import { flexibleNamePattern } from '@components/dropdown.component';

// See My Info spec: shared-demo slowness under concurrent load needs
// headroom above the 30s default test timeout. Assertion and
// action/navigation timeouts are unchanged.
test.describe.configure({ timeout: 120000 });

test.describe('Performance @smoke', () => {
  test('Manage Reviews search page loads @p0', async ({ dashboardPage, sideNav, performancePage }) => {
    await test.step('Open Performance from the side navigation', async () => {
      await dashboardPage.open();
      await sideNav.goTo('Performance');
    });
    await test.step('Manage Reviews search form is shown', async () => {
      await expect(performancePage.manageReviewsHeading).toBeVisible();
      await expect(performancePage.employeeInput).toBeVisible();
      await expect(performancePage.searchButton).toBeVisible();
      await expect(performancePage.resetButton).toBeVisible();
    });
  });

  test('search Manage Reviews with an employee filter @smoke', async ({ dashboardPage, sideNav, performancePage }) => {
    // The shared demo renames the persona without warning, so the filter
    // uses the name read live from the user menu, never a hardcoded one.
    let menuName = '';
    await test.step('Open Performance and read the current persona name', async () => {
      await dashboardPage.open();
      menuName = await dashboardPage.personaName();
      expect(menuName.length).toBeGreaterThan(0);
      await sideNav.goTo('Performance');
    });
    await test.step('Filter by the logged-in employee and search', async () => {
      const firstToken = menuName.split(/\s+/)[0];
      await performancePage.searchByEmployee(firstToken, menuName);
      await performancePage.search();
    });
    await test.step('Search runs with the employee filter applied', async () => {
      // The rendered option carries the middle name when one exists
      // ("manda akhil user"), so match on name tokens, not exact text.
      const filterValue = await performancePage.employeeFilterValue();
      expect(flexibleNamePattern(menuName).test(filterValue)).toBe(true);
      // Live demo state (5 Dec 2026): the demo holds zero performance
      // reviews, so every filtered search ends here. The assertion is the
      // search completing with a definitive empty result, not records.
      await expect(performancePage.noRecords.first()).toBeVisible();
    });
  });

  test('My Trackers page loads @smoke', async ({ dashboardPage, sideNav, performancePage }) => {
    await test.step('Open Performance', async () => {
      await dashboardPage.open();
      await sideNav.goTo('Performance');
    });
    await test.step('Open My Trackers', async () => {
      await performancePage.openMyTrackers();
    });
    await test.step('My Performance Trackers list is shown', async () => {
      await expect(performancePage.subHeading('My Performance Trackers')).toBeVisible();
      await expect(performancePage.recordCount.first()).toBeVisible();
    });
  });

  test('Employee Trackers page loads @smoke', async ({ dashboardPage, sideNav, performancePage }) => {
    await test.step('Open Performance', async () => {
      await dashboardPage.open();
      await sideNav.goTo('Performance');
    });
    await test.step('Open Employee Trackers', async () => {
      await performancePage.openEmployeeTrackers();
    });
    await test.step('Employee Performance Trackers list is shown', async () => {
      await expect(performancePage.subHeading('Employee Performance Trackers')).toBeVisible();
      await expect(performancePage.employeeInput).toBeVisible();
      await expect(performancePage.recordCount.first()).toBeVisible();
    });
  });

  test('Configure menu opens the KPIs page @regression', async ({ page, dashboardPage, sideNav, performancePage }) => {
    await test.step('Open Performance', async () => {
      await dashboardPage.open();
      await sideNav.goTo('Performance');
    });
    await test.step('Open Configure → KPIs', async () => {
      await performancePage.openKpis();
    });
    await test.step('Key Performance Indicators page is shown', async () => {
      await expect(performancePage.subHeading('Key Performance Indicators for Job Title')).toBeVisible();
      await expect(page).toHaveURL(/performance\/searchKpi/);
      await expect(performancePage.recordCount.first()).toBeVisible();
    });
  });

  test('search with no-match criteria shows No Records Found @regression', async ({ page, dashboardPage, sideNav, performancePage }) => {
    await test.step('Open Performance', async () => {
      await dashboardPage.open();
      await sideNav.goTo('Performance');
    });
    await test.step('Search with a nonsense employee name', async () => {
      await performancePage.employeeInput.fill('Zzznomatch Qqq');
      await page.keyboard.press('Escape');
      await performancePage.search();
    });
    await test.step('No Records Found is shown', async () => {
      await expect(performancePage.noRecords.first()).toBeVisible();
    });
  });
});
