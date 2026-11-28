import { test, expect } from '@fixtures/app.fixture';
import type { Page } from '@playwright/test';
import { LeavePage } from '@pages/leave.page';
import { SideNav } from '@components/side-nav.component';

/**
 * Load the app shell (Dashboard) first, then reach Leave through the side
 * navigation — the nav does not exist until a page has loaded. The goto
 * uses 60s because the config's 15s navigation timeout is too tight for
 * the shared demo under load; the explicit wait then lets the shell mount
 * (~10s) before the nav is touched, and the heading wait lets the Leave
 * List mount after the click.
 *
 * Returns the logged-in employee's current display name. The shared demo
 * renames employees without warning ('John Doe' became
 * 'mandaFirstNameTest EmployeeFullTest' on 28 Nov 2026), so the
 * employee-filter tests use this name instead of a hardcoded one.
 */
async function openLeaveModule(page: Page): Promise<string> {
  await page.goto('/web/index.php/dashboard/index', { timeout: 60000 });
  await page
    .locator('.oxd-sidepanel-body .oxd-main-menu-item')
    .first()
    .waitFor({ state: 'visible', timeout: 60000 });
  const userName = (await page.locator('.oxd-userdropdown-tab').first().textContent())?.trim() ?? '';
  await new SideNav(page).goTo('Leave');
  await page
    .locator('h6.oxd-text', { hasText: 'Leave' })
    .first()
    .waitFor({ state: 'visible', timeout: 60000 });
  return userName;
}

test.describe('Leave list and filters @smoke', () => {
  // Probed 28 Nov 2026: the demo is slow under load (shell mounts ~10s
  // after goto; hint API can take 60s), so tests get 120s each, and
  // transient demo/proxy failures (ERR_TIMED_OUT, ERR_EMPTY_RESPONSE)
  // get 2 retries. Assertions are unchanged.
  test.setTimeout(120_000);
  test.describe.configure({ retries: 2 });

  test('Leave List loads with a record count @p0', async ({ page }) => {
    const leave = new LeavePage(page);
    await test.step('Open Leave via the side navigation', async () => {
      await openLeaveModule(page);
      await expect(leave.heading).toBeVisible();
    });
    await test.step('Leave List shows its filter form and results', async () => {
      await expect(leave.fromDateInput).toBeVisible();
      await expect(leave.toDateInput).toBeVisible();
      await expect(leave.statusSelect).toBeVisible();
      await expect(leave.leaveTypeSelect).toBeVisible();
      await expect(leave.employeeNameInput).toBeVisible();
      await expect(leave.recordCount).toBeVisible();
      // Shared demo: leave records appear/disappear between runs, so the
      // count is asserted by pattern, never by exact number.
      await expect(leave.recordCount).toHaveText(/\(\d+\) Records? Found|No Records Found/);
      await expect(leave.headerCell('Employee Name')).toBeVisible();
      await expect(leave.headerCell('Leave Type')).toBeVisible();
      await expect(leave.headerCell('Status')).toBeVisible();
    });
  });

  test('Leave List filters by a date range @regression', async ({ page }) => {
    const leave = new LeavePage(page);
    await test.step('Open the Leave List', async () => {
      await openLeaveModule(page);
      await expect(leave.heading).toBeVisible();
    });
    await test.step('Filter by a wide date range', async () => {
      // Date fields are yyyy-dd-mm, so 31 Dec 2026 is '2026-31-12'.
      await leave.filterByDateRange('2020-01-01', '2026-31-12');
    });
    await test.step('Results update and the filter values stick', async () => {
      await expect(leave.recordCount).toBeVisible();
      await expect(leave.recordCount).toHaveText(/\(\d+\) Records? Found|No Records Found/);
      await expect(leave.fromDateInput).toHaveValue('2020-01-01');
      await expect(leave.toDateInput).toHaveValue('2026-31-12');
      await expect(leave.headerCell('Employee Name')).toBeVisible();
    });
  });

  test('Leave List filters by leave status @regression', async ({ page }) => {
    const leave = new LeavePage(page);
    await test.step('Open the Leave List', async () => {
      await openLeaveModule(page);
      await expect(leave.heading).toBeVisible();
    });
    await test.step('Add Taken to the status filter', async () => {
      // 'Show Leave with Status' is a multi-select: 'Pending Approval'
      // is pre-selected by default and its display text stays
      // '-- Select --', so the selection is verified via the option's
      // --selected class, not the select text.
      await leave.addStatusFilter('Taken');
      expect(await leave.isStatusSelected('Taken')).toBe(true);
    });
    await test.step('Search with the status filter', async () => {
      await leave.search();
    });
    await test.step('Results are limited to the selected statuses', async () => {
      await expect(leave.recordCount).toBeVisible();
      await expect(leave.recordCount).toHaveText(/\(\d+\) Records? Found|No Records Found/);
      const statuses = await leave.rowStatusTexts();
      for (const status of statuses) {
        expect(['Pending Approval', 'Taken']).toContain(status);
      }
    });
  });

  test('Leave List filters by leave type @regression', async ({ page }) => {
    const leave = new LeavePage(page);
    await test.step('Open the Leave List', async () => {
      await openLeaveModule(page);
      await expect(leave.heading).toBeVisible();
    });
    await test.step('Filter by CAN - Vacation leave type', async () => {
      await leave.filterByLeaveType('CAN - Vacation');
    });
    await test.step('Results update and the leave type filter sticks', async () => {
      await expect(leave.recordCount).toBeVisible();
      await expect(leave.recordCount).toHaveText(/\(\d+\) Records? Found|No Records Found/);
      await expect(leave.leaveTypeSelect).toContainText('CAN - Vacation');
    });
  });

  test('Leave List filters by employee name @regression', async ({ page }) => {
    const leave = new LeavePage(page);
    let userName = '';
    let picked = '';
    await test.step('Open the Leave List', async () => {
      userName = await openLeaveModule(page);
      await expect(leave.heading).toBeVisible();
    });
    await test.step('Filter by the logged-in employee', async () => {
      // pickEmployee returns the name exactly as the app renders it
      // (double-spaced when there is no middle name).
      picked = await leave.filterByEmployeeName(userName);
    });
    await test.step('Results update and the employee filter sticks', async () => {
      await expect(leave.recordCount).toBeVisible();
      await expect(leave.recordCount).toHaveText(/\(\d+\) Records? Found|No Records Found/);
      await expect(leave.employeeNameInput).toHaveValue(picked);
    });
  });
});

test.describe('Leave forms and pages @regression', () => {
  test.setTimeout(120_000);
  test.describe.configure({ retries: 2 });

  // NOT AUTOMATED 28 Nov 2026: the logged-in Admin user currently has no
  // leave entitlements (My Entitlements: 'No Records Found'), so the
  // Apply Leave page renders 'No Leave Types with Leave Balance' with no
  // form at all — there is nothing to open or validate. Re-enable when
  // the Admin persona has an entitled leave type again. (Assign Leave,
  // the admin flow, is unaffected and is covered below.)
  test.skip('Apply Leave form opens with all fields @smoke', async ({ page }) => {
    const leave = new LeavePage(page);
    await test.step('Open Leave via the side navigation', async () => {
      await openLeaveModule(page);
      await expect(leave.heading).toBeVisible();
    });
    await test.step('Open the Apply Leave form', async () => {
      await leave.openApplyLeave();
      await expect(leave.applyLeaveHeading).toBeVisible();
    });
    await test.step('Apply Leave fields are present', async () => {
      await expect(leave.leaveTypeSelect).toBeVisible();
      await expect(leave.fromDateInput).toBeVisible();
      await expect(leave.toDateInput).toBeVisible();
      await expect(leave.commentsInput).toBeVisible();
      await expect(leave.applyButton).toBeVisible();
    });
  });

  // NOT AUTOMATED 28 Nov 2026: same blocker as above — the Apply Leave
  // form does not render for the Admin user (no leave types with
  // balance), so there is no Apply button to submit and no validation
  // to trigger. Re-enable together with the form-opens test.
  test.skip('Apply Leave shows required-field validation on empty submit @smoke', async ({ page }) => {
    const leave = new LeavePage(page);
    await test.step('Open the Apply Leave form', async () => {
      await openLeaveModule(page);
      await leave.openApplyLeave();
      await expect(leave.applyLeaveHeading).toBeVisible();
    });
    await test.step('Submit the form empty', async () => {
      await leave.submitApplyEmpty();
    });
    await test.step('Required-field errors are shown (nothing is created)', async () => {
      await expect(leave.errorFor('Leave Type')).toHaveText('Required');
      await expect(leave.errorFor('From Date')).toHaveText('Required');
      await expect(leave.errorFor('To Date')).toHaveText('Required');
      await expect(leave.validationMessages.first()).toBeVisible();
    });
  });

  test('My Leave page loads with a record count @p0', async ({ page }) => {
    const leave = new LeavePage(page);
    await test.step('Open Leave via the side navigation', async () => {
      await openLeaveModule(page);
      await expect(leave.heading).toBeVisible();
    });
    await test.step('Open My Leave', async () => {
      await leave.openMyLeave();
      await expect(leave.fromDateInput).toBeVisible();
      await expect(leave.statusSelect).toBeVisible();
    });
    await test.step('My Leave results load', async () => {
      await expect(leave.recordCount).toBeVisible();
      await expect(leave.recordCount).toHaveText(/\(\d+\) Records? Found|No Records Found/);
      await expect(leave.headerCell('Employee Name')).toBeVisible();
      await expect(leave.headerCell('Status')).toBeVisible();
    });
  });

  test('Entitlements page loads and searches by employee @smoke', async ({ page }) => {
    const leave = new LeavePage(page);
    let userName = '';
    await test.step('Open Leave via the side navigation', async () => {
      userName = await openLeaveModule(page);
      await expect(leave.heading).toBeVisible();
    });
    await test.step('Open Employee Entitlements', async () => {
      await leave.openEntitlements();
      await expect(leave.employeeNameInput).toBeVisible();
      await expect(leave.leaveTypeSelect).toBeVisible();
      await expect(leave.leavePeriodSelect).toBeVisible();
      await expect(leave.searchButton).toBeVisible();
    });
    await test.step('Search entitlements for the logged-in employee', async () => {
      await leave.searchEntitlementsByEmployee(userName);
    });
    await test.step('Entitlement results load', async () => {
      await expect(leave.recordCount).toBeVisible();
      await expect(leave.recordCount).toHaveText(/\(\d+\) Records? Found|No Records Found/);
      await expect(leave.headerCell('Leave Type')).toBeVisible();
      await expect(leave.headerCell('Entitlement Type')).toBeVisible();
    });
  });

  test('Assign Leave form opens with all fields @smoke', async ({ page }) => {
    const leave = new LeavePage(page);
    await test.step('Open Leave via the side navigation', async () => {
      await openLeaveModule(page);
      await expect(leave.heading).toBeVisible();
    });
    await test.step('Open the Assign Leave form', async () => {
      await leave.openAssignLeave();
      await expect(leave.assignLeaveHeading).toBeVisible();
    });
    await test.step('Assign Leave fields are present', async () => {
      await expect(leave.employeeNameInput).toBeVisible();
      await expect(leave.leaveTypeSelect).toBeVisible();
      await expect(leave.fromDateInput).toBeVisible();
      await expect(leave.toDateInput).toBeVisible();
      await expect(leave.commentsInput).toBeVisible();
      await expect(leave.assignButton).toBeVisible();
    });
  });
});
