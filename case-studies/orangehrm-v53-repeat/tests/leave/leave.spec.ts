import { test, expect } from '@fixtures/app.fixture';
import type { Page } from '@playwright/test';
import type { LeavePage } from '@pages/leave.page';
import type { SideNav } from '@components/side-nav.component';

/**
 * Load the app shell (Dashboard) first, then reach Leave through the side
 * navigation — the nav does not exist until a page has loaded. The goto
 * uses 60s because the config's 15s navigation timeout is too tight for
 * the shared demo under load; the explicit wait then lets the shell mount
 * (~10s) before the nav is touched, and the heading wait lets the Leave
 * List mount after the click.
 *
 * Returns the logged-in employee's current display name. The shared demo
 * renames the persona without warning, so the employee-filter tests use
 * this name instead of a hardcoded one.
 */
async function openLeaveModule(page: Page, sideNav: SideNav): Promise<string> {
  await page.goto('/web/index.php/dashboard/index', { timeout: 60000 });
  await page
    .locator('.oxd-sidepanel-body .oxd-main-menu-item')
    .first()
    .waitFor({ state: 'visible', timeout: 60000 });
  const userName = (await page.locator('.oxd-userdropdown-tab').first().textContent())?.trim() ?? '';
  await sideNav.goTo('Leave');
  await page
    .locator('h6.oxd-text', { hasText: 'Leave' })
    .first()
    .waitFor({ state: 'visible', timeout: 60000 });
  return userName;
}

/**
 * The Apply Leave form renders only when the Admin persona currently has
 * leave entitlements — and that state flipped within 15 minutes on
 * 5 Dec 2026 (rendered ~10:00, gone ~10:15). Apply tests therefore check
 * at runtime and skip cleanly when the form does not render, instead of
 * failing on a demo-data state.
 */
async function requireApplyForm(leavePage: LeavePage): Promise<void> {
  const hasForm = await leavePage.hasApplyForm();
  test.skip(!hasForm, 'Apply Leave form does not render right now — the Admin persona has no leave types with balance');
}

test.describe('Leave list and filters @smoke', () => {
  // Probed 28 Nov 2026: the demo is slow under load (shell mounts ~10s
  // after goto; hint API can take 60s), so tests get 120s each, and
  // transient demo/proxy failures (ERR_TIMED_OUT, ERR_EMPTY_RESPONSE)
  // get 2 retries. Assertions are unchanged.
  test.describe.configure({ timeout: 120000, retries: 2 });

  test('Leave List loads with a record count @p0', async ({ page, sideNav, leavePage }) => {
    await test.step('Open Leave via the side navigation', async () => {
      await openLeaveModule(page, sideNav);
      await expect(leavePage.heading).toBeVisible();
    });
    await test.step('Leave List shows its filter form and results', async () => {
      await expect(leavePage.fromDateInput).toBeVisible();
      await expect(leavePage.toDateInput).toBeVisible();
      await expect(leavePage.statusSelect).toBeVisible();
      await expect(leavePage.leaveTypeSelect).toBeVisible();
      await expect(leavePage.employeeNameInput).toBeVisible();
      await expect(leavePage.recordCount).toBeVisible();
      // Shared demo: leave records appear/disappear between runs, so the
      // count is asserted by pattern, never by exact number.
      await expect(leavePage.recordCount).toHaveText(/\(\d+\) Records? Found|No Records Found/);
      await expect(leavePage.headerCell('Employee Name')).toBeVisible();
      await expect(leavePage.headerCell('Leave Type')).toBeVisible();
      await expect(leavePage.headerCell('Status')).toBeVisible();
    });
  });

  test('Leave List filters by a date range @regression', async ({ page, sideNav, leavePage }) => {
    await test.step('Open the Leave List', async () => {
      await openLeaveModule(page, sideNav);
      await expect(leavePage.heading).toBeVisible();
    });
    await test.step('Filter by a wide date range', async () => {
      // Date fields are yyyy-dd-mm, so 31 Dec 2026 is '2026-31-12'.
      await leavePage.filterByDateRange('2020-01-01', '2026-31-12');
    });
    await test.step('Results update and the filter values stick', async () => {
      await expect(leavePage.recordCount).toBeVisible();
      await expect(leavePage.recordCount).toHaveText(/\(\d+\) Records? Found|No Records Found/);
      await expect(leavePage.fromDateInput).toHaveValue('2020-01-01');
      await expect(leavePage.toDateInput).toHaveValue('2026-31-12');
      await expect(leavePage.headerCell('Employee Name')).toBeVisible();
    });
  });

  test('Leave List filters by leave status @regression', async ({ page, sideNav, leavePage }) => {
    await test.step('Open the Leave List', async () => {
      await openLeaveModule(page, sideNav);
      await expect(leavePage.heading).toBeVisible();
    });
    await test.step('Add Taken to the status filter', async () => {
      // 'Show Leave with Status' is a multi-select: 'Pending Approval'
      // is pre-selected by default and its display text stays
      // '-- Select --', so the selection is verified via the option's
      // --selected class, not the select text.
      await leavePage.addStatusFilter('Taken');
      expect(await leavePage.isStatusSelected('Taken')).toBe(true);
    });
    await test.step('Search with the status filter', async () => {
      await leavePage.search();
    });
    await test.step('Results are limited to the selected statuses', async () => {
      await expect(leavePage.recordCount).toBeVisible();
      await expect(leavePage.recordCount).toHaveText(/\(\d+\) Records? Found|No Records Found/);
      const statuses = await leavePage.rowStatusTexts();
      for (const status of statuses) {
        expect(['Pending Approval', 'Taken']).toContain(status);
      }
    });
  });

  test('Leave List filters by leave type @regression', async ({ page, sideNav, leavePage }) => {
    await test.step('Open the Leave List', async () => {
      await openLeaveModule(page, sideNav);
      await expect(leavePage.heading).toBeVisible();
    });
    await test.step('Filter by CAN - Vacation leave type', async () => {
      await leavePage.filterByLeaveType('CAN - Vacation');
    });
    await test.step('Results update and the leave type filter sticks', async () => {
      await expect(leavePage.recordCount).toBeVisible();
      await expect(leavePage.recordCount).toHaveText(/\(\d+\) Records? Found|No Records Found/);
      await expect(leavePage.leaveTypeSelect).toContainText('CAN - Vacation');
    });
  });

  test('Leave List filters by employee name @regression', async ({ page, sideNav, leavePage }) => {
    let userName = '';
    let picked = '';
    await test.step('Open the Leave List', async () => {
      userName = await openLeaveModule(page, sideNav);
      await expect(leavePage.heading).toBeVisible();
    });
    await test.step('Filter by the logged-in employee', async () => {
      // pickEmployee returns the name exactly as the app renders it
      // (double-spaced when there is no middle name).
      picked = await leavePage.filterByEmployeeName(userName);
    });
    await test.step('Results update and the employee filter sticks', async () => {
      await expect(leavePage.recordCount).toBeVisible();
      await expect(leavePage.recordCount).toHaveText(/\(\d+\) Records? Found|No Records Found/);
      await expect(leavePage.employeeNameInput).toHaveValue(picked);
    });
  });
});

test.describe('Leave forms and pages @regression', () => {
  test.describe.configure({ timeout: 120000, retries: 2 });

  test('Apply Leave form opens with all fields @smoke', async ({ page, sideNav, leavePage }) => {
    await test.step('Open Leave via the side navigation', async () => {
      await openLeaveModule(page, sideNav);
      await expect(leavePage.heading).toBeVisible();
    });
    await test.step('Open the Apply Leave form', async () => {
      await leavePage.openApplyLeave();
      await expect(leavePage.applyLeaveHeading).toBeVisible();
    });
    await test.step('Apply Leave form renders when the persona has entitlements', async () => {
      await requireApplyForm(leavePage);
    });
    await test.step('Apply Leave fields are present', async () => {
      await expect(leavePage.leaveTypeSelect).toBeVisible();
      await expect(leavePage.fromDateInput).toBeVisible();
      await expect(leavePage.toDateInput).toBeVisible();
      await expect(leavePage.commentsInput).toBeVisible();
      await expect(leavePage.applyButton).toBeVisible();
    });
  });

  test('Apply Leave shows required-field validation on empty submit @smoke', async ({ page, sideNav, leavePage }) => {
    await test.step('Open the Apply Leave form', async () => {
      await openLeaveModule(page, sideNav);
      await leavePage.openApplyLeave();
      await expect(leavePage.applyLeaveHeading).toBeVisible();
    });
    await test.step('Apply Leave form renders when the persona has entitlements', async () => {
      await requireApplyForm(leavePage);
    });
    await test.step('Submit the form empty', async () => {
      await leavePage.submitApplyEmpty();
    });
    await test.step('Required-field errors are shown (nothing is created)', async () => {
      // Probed 5 Dec 2026 ~10:00 GMT: empty submit gives exactly 3
      // "Required" — Leave Type, From Date, To Date.
      await expect(leavePage.errorFor('Leave Type')).toHaveText('Required');
      await expect(leavePage.errorFor('From Date')).toHaveText('Required');
      await expect(leavePage.errorFor('To Date')).toHaveText('Required');
      await expect(leavePage.validationMessages.filter({ hasText: 'Required' })).toHaveCount(3);
    });
  });

  test('My Leave page loads with a record count @p0', async ({ page, sideNav, leavePage }) => {
    await test.step('Open Leave via the side navigation', async () => {
      await openLeaveModule(page, sideNav);
      await expect(leavePage.heading).toBeVisible();
    });
    await test.step('Open My Leave', async () => {
      await leavePage.openMyLeave();
      await expect(leavePage.fromDateInput).toBeVisible();
      await expect(leavePage.statusSelect).toBeVisible();
    });
    await test.step('My Leave results load', async () => {
      await expect(leavePage.recordCount).toBeVisible();
      await expect(leavePage.recordCount).toHaveText(/\(\d+\) Records? Found|No Records Found/);
      await expect(leavePage.headerCell('Employee Name')).toBeVisible();
      await expect(leavePage.headerCell('Status')).toBeVisible();
    });
  });

  test('Entitlements page loads and searches by employee @smoke', async ({ page, sideNav, leavePage }) => {
    let userName = '';
    await test.step('Open Leave via the side navigation', async () => {
      userName = await openLeaveModule(page, sideNav);
      await expect(leavePage.heading).toBeVisible();
    });
    await test.step('Open Employee Entitlements', async () => {
      await leavePage.openEntitlements();
      await expect(leavePage.employeeNameInput).toBeVisible();
      await expect(leavePage.leaveTypeSelect).toBeVisible();
      await expect(leavePage.leavePeriodSelect).toBeVisible();
      await expect(leavePage.searchButton).toBeVisible();
    });
    await test.step('Search entitlements for the logged-in employee', async () => {
      await leavePage.searchEntitlementsByEmployee(userName);
    });
    await test.step('Entitlement results load', async () => {
      await expect(leavePage.recordCount).toBeVisible();
      await expect(leavePage.recordCount).toHaveText(/\(\d+\) Records? Found|No Records Found/);
      await expect(leavePage.headerCell('Leave Type')).toBeVisible();
      await expect(leavePage.headerCell('Entitlement Type')).toBeVisible();
    });
  });

  test('Assign Leave form opens with all fields @smoke', async ({ page, sideNav, leavePage }) => {
    await test.step('Open Leave via the side navigation', async () => {
      await openLeaveModule(page, sideNav);
      await expect(leavePage.heading).toBeVisible();
    });
    await test.step('Open the Assign Leave form', async () => {
      await leavePage.openAssignLeave();
      await expect(leavePage.assignLeaveHeading).toBeVisible();
    });
    await test.step('Assign Leave fields are present', async () => {
      await expect(leavePage.employeeNameInput).toBeVisible();
      await expect(leavePage.leaveTypeSelect).toBeVisible();
      await expect(leavePage.fromDateInput).toBeVisible();
      await expect(leavePage.toDateInput).toBeVisible();
      await expect(leavePage.commentsInput).toBeVisible();
      await expect(leavePage.assignButton).toBeVisible();
    });
  });
});
