import { test, expect } from '@fixtures/app.fixture';
import { EmployeeBuilder } from '@data/employee.builder';

// The shared demo is heavily loaded by parallel batches; give each test a
// larger budget than the 30s default. Assertions are unchanged.
test.describe.configure({ timeout: 120000 });

test.describe('PIM employee list @smoke', () => {
  test('employee list loads with a record count @p0', async ({ pimPage }) => {
    await test.step('Open PIM from the side navigation', async () => {
      await pimPage.open();
      await expect(pimPage.heading).toBeVisible({ timeout: 30000 });
    });
    await test.step('Record count and rows are shown', async () => {
      await expect(pimPage.recordCount).toContainText(/\(\d+\) Records? Found/);
      await expect(pimPage.rows.first()).toBeVisible();
    });
  });

  test('search by employee name returns the matching employee @smoke', async ({ page, pimPage, addEmployeePage, employeeSearch }) => {
    // The v1 seed employee (Amelia Brown) is gone from the demo, so the
    // test creates its own employee first, then searches for it — the
    // search path is exercised against a record known to exist.
    const employee = EmployeeBuilder.newEmployee();
    await test.step('Create an employee with unique data', async () => {
      await addEmployeePage.open();
      await addEmployeePage.createEmployee(employee);
      await expect(addEmployeePage.successToast).toContainText('Successfully Saved', { timeout: 30000 });
    });
    await test.step('Search for the new employee by name', async () => {
      await pimPage.open();
      await expect(pimPage.heading).toBeVisible({ timeout: 30000 });
      await employeeSearch.searchByName(`${employee.firstName} ${employee.middleName} ${employee.lastName}`);
    });
    await test.step('Exactly one matching record is shown', async () => {
      await expect(pimPage.recordCount).toHaveText('(1) Record Found', { timeout: 30000 });
      // The first+middle name render in one cell ("Auto... Qa"), so match
      // on substrings of the row text (web-first, auto-retrying) rather
      // than exact cell values. The row read must also wait for the
      // filtered re-render — a raw cell read can land on the stale row.
      await expect(pimPage.rows.first()).toContainText(employee.firstName);
      await expect(pimPage.rows.first()).toContainText(employee.lastName);
    });
    await expect(page).toHaveURL(/pim\/viewEmployeeList/);
  });

  test('search by employee id returns the matching employee @smoke', async ({ pimPage, addEmployeePage, employeeSearch }) => {
    const employee = EmployeeBuilder.newEmployee();
    await test.step('Create an employee with a unique employee ID', async () => {
      await addEmployeePage.open();
      await addEmployeePage.createEmployee(employee);
      await expect(addEmployeePage.successToast).toContainText('Successfully Saved', { timeout: 30000 });
    });
    await test.step('Search for the new employee by id', async () => {
      await pimPage.open();
      await expect(pimPage.heading).toBeVisible({ timeout: 30000 });
      await employeeSearch.searchById(employee.employeeId);
    });
    await test.step('Exactly one matching record is shown', async () => {
      await expect(pimPage.recordCount).toHaveText('(1) Record Found', { timeout: 30000 });
      // Row-level substring assertions (web-first, auto-retrying): a raw
      // cell read can land on the stale pre-filter row.
      await expect(pimPage.rows.first()).toContainText(employee.employeeId);
      await expect(pimPage.rows.first()).toContainText(employee.firstName);
      await expect(pimPage.rows.first()).toContainText(employee.lastName);
    });
  });

  test('search with no match shows No Records Found @regression', async ({ pimPage, employeeSearch }) => {
    await test.step('Open the Employee List', async () => {
      await pimPage.open();
      await expect(pimPage.heading).toBeVisible({ timeout: 30000 });
    });
    await test.step('Search for a name that does not exist', async () => {
      await employeeSearch.searchByNameText('Zzqx NoSuchPerson 0000');
    });
    await test.step('No Records Found is shown', async () => {
      await expect(pimPage.noRecords).toBeVisible({ timeout: 30000 });
    });
  });

  test('Employment Status filter narrows results to that status @regression', async ({ pimPage, employeeSearch }) => {
    await test.step('Open the Employee List', async () => {
      await pimPage.open();
      await expect(pimPage.heading).toBeVisible({ timeout: 30000 });
    });
    await test.step('Filter by Full-Time Permanent', async () => {
      await employeeSearch.filterByEmploymentStatus('Full-Time Permanent');
    });
    await test.step('Every listed row has that employment status', async () => {
      const statuses = await pimPage.employmentStatuses();
      expect(statuses.length).toBeGreaterThan(0);
      for (const status of statuses) {
        expect(status).toBe('Full-Time Permanent');
      }
    });
  });

  test('Job Title filter narrows results to that job title @regression', async ({ pimPage, employeeSearch }) => {
    await test.step('Open the Employee List', async () => {
      await pimPage.open();
      await expect(pimPage.heading).toBeVisible({ timeout: 30000 });
    });
    await test.step('Filter by Software Engineer', async () => {
      await employeeSearch.filterByJobTitle('Software Engineer');
    });
    await test.step('Every listed row has that job title', async () => {
      const titles = await pimPage.jobTitles();
      expect(titles.length).toBeGreaterThan(0);
      for (const title of titles) {
        expect(title).toBe('Software Engineer');
      }
    });
  });

  test('Supervisor Name filter returns no records for a supervisor with no reports @regression', async ({ pimPage, addEmployeePage, employeeSearch }) => {
    // A brand-new employee has no direct reports, so filtering by them as
    // supervisor must return an empty list. The employee is created first
    // so the supervisor name is known to exist as a suggestion.
    const employee = EmployeeBuilder.newEmployee();
    await test.step('Create an employee with unique data', async () => {
      await addEmployeePage.open();
      await addEmployeePage.createEmployee(employee);
      await expect(addEmployeePage.successToast).toContainText('Successfully Saved', { timeout: 30000 });
    });
    await test.step('Open the Employee List', async () => {
      await pimPage.open();
      await expect(pimPage.heading).toBeVisible({ timeout: 30000 });
    });
    await test.step('Filter by the new employee as supervisor', async () => {
      await employeeSearch.searchBySupervisor(`${employee.firstName} ${employee.middleName} ${employee.lastName}`);
    });
    await test.step('No Records Found is shown', async () => {
      await expect(pimPage.noRecords).toBeVisible({ timeout: 30000 });
    });
  });
});

test.describe('PIM navigation @regression', () => {
  test('pagination changes the listed rows @regression', async ({ pimPage }) => {
    // v1 skipped this (no pagination controls even at 147 records). The
    // 5 Dec 2026 probes found page buttons "1","2" in the DOM at 49–99
    // records, so the test runs when a visible page-2 control exists and
    // skips cleanly when the demo renders a single page again.
    await test.step('Open the Employee List', async () => {
      await pimPage.open();
      await expect(pimPage.heading).toBeVisible({ timeout: 30000 });
      await expect(pimPage.rows.first()).toBeVisible();
    });
    const hasPageTwo = await pimPage.hasPaginationPage('2');
    test.skip(!hasPageTwo, 'Employee list renders a single page right now — no page 2 control');
    let pageOneFirstRow = '';
    await test.step('Capture the rows on page 1', async () => {
      pageOneFirstRow = (await pimPage.firstRowCellTexts()).join('|');
      expect(pageOneFirstRow.length).toBeGreaterThan(0);
    });
    await test.step('Go to page 2', async () => {
      await pimPage.goToPage('2');
    });
    await test.step('The listed rows change', async () => {
      await expect(pimPage.rows.first()).toBeVisible();
      const pageTwoFirstRow = (await pimPage.firstRowCellTexts()).join('|');
      expect(pageTwoFirstRow.length).toBeGreaterThan(0);
      expect(pageTwoFirstRow).not.toBe(pageOneFirstRow);
    });
  });

  test('Reports page loads from the PIM top menu @regression', async ({ page, pimPage }) => {
    await test.step('Open the Employee List', async () => {
      await pimPage.open();
      await expect(pimPage.heading).toBeVisible({ timeout: 30000 });
    });
    await test.step('Open Reports from the top menu', async () => {
      await pimPage.openReports();
    });
    await test.step('Employee Reports page is shown', async () => {
      await expect(page).toHaveURL(/pim\/viewDefinedPredefinedReports/);
      await expect(page.getByText('Employee Reports').first()).toBeVisible();
      await expect(page.getByText('PIM Sample Report')).toBeVisible();
    });
  });

  test('Configuration page loads from the PIM top menu @regression', async ({ page, pimPage }) => {
    await test.step('Open the Employee List', async () => {
      await pimPage.open();
      await expect(pimPage.heading).toBeVisible({ timeout: 30000 });
    });
    await test.step('Open Configuration > Optional Fields', async () => {
      await pimPage.openConfiguration('Optional Fields');
    });
    await test.step('Optional Fields configuration page is shown', async () => {
      await expect(page).toHaveURL(/pim\/configurePim/);
      await expect(page.getByText('Show Deprecated Fields')).toBeVisible();
      await expect(page.getByText('Show SSN field in Personal Details')).toBeVisible();
    });
  });
});
