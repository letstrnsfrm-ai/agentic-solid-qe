import { test, expect } from '@fixtures/app.fixture';
import { PimPage } from '@pages/pim.page';
import { DashboardPage } from '@pages/dashboard.page';
import { EmployeeSearch } from '@components/employee-search.component';
import { SideNav } from '@components/side-nav.component';
import { EmployeeBuilder } from '@data/employee.builder';

// The shared demo is heavily loaded by parallel batches; give each test a
// larger budget than the 30s default. Assertions are unchanged.
test.beforeEach(async () => {
  test.setTimeout(90000);
});

test.describe('PIM employee list @smoke', () => {
  test('employee list loads with a record count @p0', async ({ page }) => {
    const pim = new PimPage(page);
    const dashboard = new DashboardPage(page);
    const nav = new SideNav(page);
    await test.step('Open PIM from the side navigation', async () => {
      // The side nav only exists once an app page has loaded.
      await dashboard.open();
      await nav.goTo('PIM');
      await expect(pim.heading).toBeVisible({ timeout: 30000 });
      await expect(page).toHaveURL(/pim\/viewEmployeeList/);
    });
    await test.step('Record count and rows are shown', async () => {
      await expect(pim.recordCount).toContainText(/\(\d+\) Records? Found/);
      await expect(pim.rows.first()).toBeVisible();
    });
  });

  test('search by employee name returns the matching employee @smoke', async ({ page }) => {
    const pim = new PimPage(page);
    const search = new EmployeeSearch(page);
    const seed = EmployeeBuilder.seedEmployee();
    await test.step('Open the Employee List', async () => {
      await pim.open();
      await expect(pim.heading).toBeVisible({ timeout: 30000 });
    });
    await test.step('Search for the seed employee Amelia Brown', async () => {
      await search.searchByName(`${seed.firstName} ${seed.lastName}`);
    });
    await test.step('Exactly one matching record is shown', async () => {
      await expect(pim.recordCount).toHaveText('(1) Record Found', { timeout: 30000 });
      // Row text concatenates cells without separators ("AmeliaBrown"),
      // so assert on the individual cells instead of the whole row.
      const cells = await pim.firstRowCellTexts();
      expect(cells).toContain(seed.firstName);
      expect(cells).toContain(seed.lastName);
    });
  });

  test('search by employee id returns the matching employee @smoke', async ({ page }) => {
    const pim = new PimPage(page);
    const search = new EmployeeSearch(page);
    const seed = EmployeeBuilder.seedEmployee();
    await test.step('Open the Employee List', async () => {
      await pim.open();
      await expect(pim.heading).toBeVisible({ timeout: 30000 });
    });
    await test.step('Search for seed employee id 01715 (Amelia Brown)', async () => {
      await search.searchById(seed.employeeId);
    });
    await test.step('Exactly one matching record is shown', async () => {
      await expect(pim.recordCount).toHaveText('(1) Record Found', { timeout: 30000 });
      const cells = await pim.firstRowCellTexts();
      expect(cells).toContain(seed.employeeId);
      expect(cells).toContain(seed.firstName);
      expect(cells).toContain(seed.lastName);
    });
  });

  test('search with no match shows No Records Found @regression', async ({ page }) => {
    const pim = new PimPage(page);
    const search = new EmployeeSearch(page);
    await test.step('Open the Employee List', async () => {
      await pim.open();
      await expect(pim.heading).toBeVisible({ timeout: 30000 });
    });
    await test.step('Search for a name that does not exist', async () => {
      await search.searchByNameText('Zzqx NoSuchPerson 0000');
    });
    await test.step('No Records Found is shown', async () => {
      await expect(pim.noRecords).toBeVisible({ timeout: 30000 });
    });
  });

  test('Employment Status filter narrows results to that status @regression', async ({ page }) => {
    const pim = new PimPage(page);
    const search = new EmployeeSearch(page);
    await test.step('Open the Employee List', async () => {
      await pim.open();
      await expect(pim.heading).toBeVisible({ timeout: 30000 });
    });
    await test.step('Filter by Full-Time Permanent', async () => {
      await search.filterByEmploymentStatus('Full-Time Permanent');
    });
    await test.step('Every listed row has that employment status', async () => {
      const statuses = await pim.employmentStatuses();
      expect(statuses.length).toBeGreaterThan(0);
      for (const status of statuses) {
        expect(status).toBe('Full-Time Permanent');
      }
    });
  });

  test('Job Title filter narrows results to that job title @regression', async ({ page }) => {
    const pim = new PimPage(page);
    const search = new EmployeeSearch(page);
    await test.step('Open the Employee List', async () => {
      await pim.open();
      await expect(pim.heading).toBeVisible({ timeout: 30000 });
    });
    await test.step('Filter by Software Engineer', async () => {
      await search.filterByJobTitle('Software Engineer');
    });
    await test.step('Every listed row has that job title', async () => {
      const titles = await pim.jobTitles();
      expect(titles.length).toBeGreaterThan(0);
      for (const title of titles) {
        expect(title).toBe('Software Engineer');
      }
    });
  });

  test('Supervisor Name filter returns no records for a supervisor with no reports @regression', async ({ page }) => {
    const pim = new PimPage(page);
    const search = new EmployeeSearch(page);
    const seed = EmployeeBuilder.seedEmployee();
    await test.step('Open the Employee List', async () => {
      await pim.open();
      await expect(pim.heading).toBeVisible({ timeout: 30000 });
    });
    // The current demo data has no supervisor relationships (verified live
    // for Amelia Brown), so the filter's correct result for a valid
    // supervisor is an empty list. The positive path cannot be exercised
    // until the data gains a supervisor with reports.
    await test.step('Filter by supervisor Amelia Brown', async () => {
      await search.searchBySupervisor(`${seed.firstName} ${seed.lastName}`);
    });
    await test.step('No Records Found is shown', async () => {
      await expect(pim.noRecords).toBeVisible({ timeout: 30000 });
    });
  });
});

test.describe('PIM navigation @regression', () => {
  test('pagination changes the listed rows @regression', async ({ page }) => {
    // NOT AUTOMATED: the employee list renders all rows on a single page
    // with no pagination controls — verified live at 147 records (28 Nov
    // 2026): no .oxd-pagination element, no page buttons. The intended
    // steps below run if the demo ever paginates the list.
    test.skip(true, 'Employee list has no pagination controls even at 147 records');
    const pim = new PimPage(page);
    const nav = new SideNav(page);
    await test.step('Open the Employee List', async () => {
      await nav.goTo('PIM');
      await expect(pim.heading).toBeVisible({ timeout: 30000 });
    });
    await test.step('Capture the rows on page 1', async () => {
      await expect(pim.rows.first()).toBeVisible();
    });
    await test.step('Go to page 2', async () => {
      await pim.paginationBar.getByRole('button', { name: '2' }).click();
    });
    await test.step('The listed rows change', async () => {
      await expect(pim.rows.first()).toBeVisible();
    });
  });

  test('Reports page loads from the PIM top menu @regression', async ({ page }) => {
    const pim = new PimPage(page);
    await test.step('Open the Employee List', async () => {
      await pim.open();
      await expect(pim.heading).toBeVisible({ timeout: 30000 });
    });
    await test.step('Open Reports from the top menu', async () => {
      await pim.openReports();
    });
    await test.step('Employee Reports page is shown', async () => {
      await expect(page).toHaveURL(/pim\/viewDefinedPredefinedReports/);
      await expect(page.getByText('Employee Reports').first()).toBeVisible();
      await expect(page.getByText('PIM Sample Report')).toBeVisible();
    });
  });

  test('Configuration page loads from the PIM top menu @regression', async ({ page }) => {
    const pim = new PimPage(page);
    await test.step('Open the Employee List', async () => {
      await pim.open();
      await expect(pim.heading).toBeVisible({ timeout: 30000 });
    });
    await test.step('Open Configuration > Optional Fields', async () => {
      await pim.openConfiguration('Optional Fields');
    });
    await test.step('Optional Fields configuration page is shown', async () => {
      await expect(page).toHaveURL(/pim\/configurePim/);
      await expect(page.getByText('Show Deprecated Fields')).toBeVisible();
      await expect(page.getByText('Show SSN field in Personal Details')).toBeVisible();
    });
  });
});
