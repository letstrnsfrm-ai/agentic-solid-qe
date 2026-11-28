import { test, expect } from '@fixtures/app.fixture';
import { DashboardPage } from '@pages/dashboard.page';
import { DirectoryPage } from '@pages/directory.page';
import { SideNav } from '@components/side-nav.component';

test.describe('Directory @smoke', () => {
  // See My Info spec: shared-demo slowness under concurrent load needs
  // headroom above the 30s default test timeout. Assertion and
  // action/navigation timeouts are unchanged.
  test.setTimeout(120_000);

  test('Directory loads with a record count @p0', async ({ page }) => {
    const dashboard = new DashboardPage(page);
    const nav = new SideNav(page);
    const directory = new DirectoryPage(page);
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

  test('search Directory by employee name @smoke', async ({ page }) => {
    const dashboard = new DashboardPage(page);
    const nav = new SideNav(page);
    const directory = new DirectoryPage(page);
    await test.step('Open Directory', async () => {
      await dashboard.open();
      await nav.goTo('Directory');
    });
    await test.step('Search by employee name John Mike Doe', async () => {
      await directory.searchByEmployee('John', 'John Mike Doe');
      await directory.search();
    });
    await test.step('Only the matching employee card is shown', async () => {
      // Single result renders singular: "(1) Record Found" (probed live).
      await expect(directory.recordCount.first()).toHaveText('(1) Record Found', { timeout: 20000 });
      await expect(directory.card('John Mike Doe')).toBeVisible();
    });
  });

  test('search Directory by Job Title @smoke', async ({ page }) => {
    const dashboard = new DashboardPage(page);
    const nav = new SideNav(page);
    const directory = new DirectoryPage(page);
    await test.step('Open Directory', async () => {
      await dashboard.open();
      await nav.goTo('Directory');
    });
    await test.step('Filter by Job Title HR Manager', async () => {
      await directory.selectJobTitle('HR Manager');
      await directory.search();
    });
    await test.step('Matching cards show the HR Manager title', async () => {
      const card = directory.card('John Mike Doe');
      await expect(card).toBeVisible();
      await expect(directory.cardSubtitle(card)).toHaveText('HR Manager');
    });
  });

  test('search Directory by Location @smoke', async ({ page }) => {
    const dashboard = new DashboardPage(page);
    const nav = new SideNav(page);
    const directory = new DirectoryPage(page);
    await test.step('Open Directory', async () => {
      await dashboard.open();
      await nav.goTo('Directory');
    });
    await test.step('Filter by Location Texas R&D', async () => {
      await directory.selectLocation('Texas R&D');
      await directory.search();
    });
    await test.step('Matching cards are at Texas R&D', async () => {
      const card = directory.card('John Mike Doe');
      await expect(card).toBeVisible();
      await expect(directory.cardBody(card)).toContainText('Texas R&D');
    });
  });

  test('Reset clears Directory filters @regression', async ({ page }) => {
    const dashboard = new DashboardPage(page);
    const nav = new SideNav(page);
    const directory = new DirectoryPage(page);
    let fullCount = '';
    await test.step('Open Directory and note the full record count', async () => {
      await dashboard.open();
      await nav.goTo('Directory');
      await expect(directory.recordCount.first()).toBeVisible();
      fullCount = await directory.recordCountText();
    });
    await test.step('Filter down to one employee', async () => {
      await directory.searchByEmployee('John', 'John Mike Doe');
      await directory.search();
      await expect(directory.recordCount.first()).toHaveText('(1) Record Found', { timeout: 20000 });
    });
    await test.step('Reset restores the full list', async () => {
      await directory.reset();
      expect(await directory.employeeFilterValue()).toBe('');
      await expect(directory.recordCount.first()).toHaveText(fullCount, { timeout: 20000 });
    });
  });

  test('Directory result card shows job title and location @regression', async ({ page }) => {
    const dashboard = new DashboardPage(page);
    const nav = new SideNav(page);
    const directory = new DirectoryPage(page);
    await test.step('Open Directory', async () => {
      await dashboard.open();
      await nav.goTo('Directory');
    });
    await test.step('John Mike Doe card shows title, sub unit and location', async () => {
      const card = directory.card('John Mike Doe');
      await expect(card).toBeVisible();
      await expect(directory.cardSubtitle(card)).toHaveText('HR Manager');
      await expect(directory.cardBody(card)).toContainText('Human Resources');
      await expect(directory.cardBody(card)).toContainText('Texas R&D');
    });
  });
});
