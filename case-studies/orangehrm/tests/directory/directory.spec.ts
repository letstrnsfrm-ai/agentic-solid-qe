import { test, expect } from '@fixtures/app.fixture';

test.describe('Directory @smoke', () => {
  // See My Info spec: shared-demo slowness under concurrent load needs
  // headroom above the 30s default test timeout. Assertion and
  // action/navigation timeouts are unchanged.
  test.setTimeout(120_000);

  test('Directory loads with a record count @p0', async ({ dashboardPage: dashboard, sideNav: nav, directoryPage: directory }) => {
    await test.step('Open Directory from the side navigation', async () => {
      await dashboard.open();
      await nav.goTo('Directory');
    });
    await test.step('Directory list and record count are shown', async () => {
      await expect(directory.heading).toBeVisible();
      await expect(directory.recordCount.first()).toBeVisible();
      expect(await directory.cards.count()).toBeGreaterThan(0);
    });
  });

  test('search Directory by employee name @smoke', async ({
    dashboardPage: dashboard,
    sideNav: nav,
    directoryPage: directory,
    orangeHrmSeeder,
  }) => {
    const liveEmployee = await orangeHrmSeeder.readLiveDirectoryEmployee();
    test.skip(!liveEmployee.fullName, 'No live employees returned by Directory API on shared demo');
    await test.step('Open Directory', async () => {
      await dashboard.open();
      await nav.goTo('Directory');
    });
    await test.step('Search by live employee name from Directory API', async () => {
      await directory.searchByEmployee(liveEmployee.firstName, liveEmployee.fullName);
      await directory.search();
    });
    await test.step('Matching employee card is shown', async () => {
      await expect(directory.recordCount.first()).toContainText(/\(\d+\) Records? Found/, { timeout: 20000 });
      await expect(directory.card(liveEmployee.fullName)).toBeVisible();
    });
  });

  test('search Directory by Job Title @smoke', async ({
    dashboardPage: dashboard,
    sideNav: nav,
    directoryPage: directory,
    orangeHrmSeeder,
  }) => {
    const liveEmployee = await orangeHrmSeeder.readLiveDirectoryEmployee();
    test.skip(!liveEmployee.jobTitle, 'No live directory employee with a Job Title on shared demo');
    await test.step('Open Directory', async () => {
      await dashboard.open();
      await nav.goTo('Directory');
    });
    await test.step('Filter by live employee Job Title', async () => {
      await directory.selectJobTitle(liveEmployee.jobTitle!);
      await directory.search();
    });
    await test.step('Matching card shows the selected Job Title', async () => {
      const card = directory.card(liveEmployee.fullName);
      await expect(card).toBeVisible();
      await expect(directory.cardSubtitle(card)).toHaveText(liveEmployee.jobTitle!);
    });
  });

  test('search Directory by Location @smoke', async ({ dashboardPage: dashboard, sideNav: nav, directoryPage: directory }) => {
    await test.step('Open Directory', async () => {
      await dashboard.open();
      await nav.goTo('Directory');
    });
    await test.step('Filter by Location Texas R&D', async () => {
      await directory.selectLocation('Texas R&D');
      await directory.search();
    });
    await test.step('Matching cards are at Texas R&D', async () => {
      const firstCard = directory.cards.first();
      await expect(firstCard).toBeVisible();
      await expect(directory.cardBody(firstCard)).toContainText('Texas R&D');
    });
  });

  test('Reset clears Directory filters @regression', async ({
    dashboardPage: dashboard,
    sideNav: nav,
    directoryPage: directory,
    orangeHrmSeeder,
  }) => {
    const liveEmployee = await orangeHrmSeeder.readLiveDirectoryEmployee();
    test.skip(!liveEmployee.fullName, 'No live employees returned by Directory API on shared demo');
    let fullCount = '';
    await test.step('Open Directory and note the full record count', async () => {
      await dashboard.open();
      await nav.goTo('Directory');
      await expect(directory.recordCount.first()).toBeVisible();
      fullCount = await directory.recordCountText();
    });
    await test.step('Filter down to a live employee', async () => {
      await directory.searchByEmployee(liveEmployee.firstName, liveEmployee.fullName);
      await directory.search();
      await expect(directory.card(liveEmployee.fullName)).toBeVisible({ timeout: 20000 });
    });
    await test.step('Reset restores the full list', async () => {
      await directory.reset();
      expect(await directory.employeeFilterValue()).toBe('');
      await expect(directory.recordCount.first()).toHaveText(fullCount, { timeout: 20000 });
    });
  });

  test('Directory result card shows employee details @regression', async ({
    dashboardPage: dashboard,
    sideNav: nav,
    directoryPage: directory,
    orangeHrmSeeder,
  }) => {
    const liveEmployee = await orangeHrmSeeder.readLiveDirectoryEmployee();
    test.skip(!liveEmployee.fullName, 'No live employees returned by Directory API on shared demo');
    await test.step('Open Directory', async () => {
      await dashboard.open();
      await nav.goTo('Directory');
    });
    await test.step('Live employee card renders in the directory', async () => {
      const card = directory.card(liveEmployee.fullName);
      await expect(card).toBeVisible();
      if (liveEmployee.jobTitle) {
        await expect(directory.cardSubtitle(card)).toHaveText(liveEmployee.jobTitle);
      }
    });
  });
});
