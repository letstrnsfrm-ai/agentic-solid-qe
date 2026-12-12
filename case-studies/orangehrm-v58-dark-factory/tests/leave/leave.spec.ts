import { test, expect } from '@fixtures/pages.fixture';

test.describe('Leave', () => {
  test('leave list loads into a definitive state @p0', async ({ leavePage }) => {
    await test.step('open the leave list', async () => {
      await leavePage.gotoLeaveList();
    });
    await test.step('requests or the empty state are shown with a count', async () => {
      expect(await leavePage.table.countText()).toMatch(/Records Found/);
    });
  });

  test('leave list filters by a date range @regression', async ({ leavePage }) => {
    await test.step('filter leave by a wide date range', async () => {
      await leavePage.gotoLeaveList();
      await leavePage.filterByDateRange('2020-01-01', '2030-12-31');
    });
    await test.step('the filtered list settles with a count', async () => {
      expect(await leavePage.table.countText()).toMatch(/Records Found/);
    });
  });

  test('leave list filters by leave status @regression', async ({ leavePage }) => {
    let picked: string | null = null;
    await test.step('filter by a live leave status', async () => {
      await leavePage.gotoLeaveList();
      picked = await leavePage.filterByStatus();
    });
    await test.step('the filtered list settles with a count', async () => {
      test.skip(!picked, '@guard-reason: no leave-status options on the live demo');
      expect(await leavePage.table.countText()).toMatch(/Records Found/);
    });
  });

  test('leave list filters by leave type @regression', async ({ leavePage }) => {
    let picked: string | null = null;
    await test.step('filter by a live leave type', async () => {
      await leavePage.gotoLeaveList();
      picked = await leavePage.filterByType();
    });
    await test.step('the filtered list settles with a count', async () => {
      test.skip(!picked, '@guard-reason: no leave-type options on the live demo');
      expect(await leavePage.table.countText()).toMatch(/Records Found/);
    });
  });

  test('leave list filters by employee name @regression', async ({ leavePage, stateSeeder }) => {
    let picked: string | null = null;
    await test.step('filter leave for a live employee', async () => {
      const sample = await stateSeeder.sampleNamedEmployee();
      test.skip(!sample, '@guard-reason: no named employee sample from the live API');
      await leavePage.gotoLeaveList();
      picked = await leavePage.filterByEmployee(`${sample?.firstName} ${sample?.lastName}`);
    });
    await test.step('the filtered list settles with a count', async () => {
      test.skip(!picked, '@guard-reason: employee name autocomplete offered no match');
      expect(await leavePage.table.countText()).toMatch(/Records Found/);
    });
  });

  test('apply leave reaches a definitive state @smoke @oracle:leave-apply-state', async ({ leavePage }) => {
    let state = '';
    await test.step('open apply leave', async () => {
      state = await leavePage.gotoApply();
    });
    await test.step('either the form or the no-balance state is shown', async () => {
      expect(['form', 'no-balance']).toContain(state);
    });
  });

  test('apply leave requires its fields on empty submit @smoke', async ({ leavePage }) => {
    let messages: string[] = [];
    await test.step('submit the empty apply form when it is offered', async () => {
      const state = await leavePage.gotoApply();
      test.skip(state !== 'form', '@guard-reason: persona has no leave balance, apply form not offered');
      messages = await leavePage.attemptEmptyApply();
    });
    await test.step('missing fields are flagged', async () => {
      expect(messages).toContain('Required');
    });
  });

  test('my leave loads into a definitive state @p0', async ({ leavePage }) => {
    await test.step('open my leave', async () => {
      await leavePage.gotoMyLeave();
    });
    await test.step('own requests or the empty state are shown', async () => {
      expect(await leavePage.table.countText()).toMatch(/Records Found/);
    });
  });

  test('entitlements search by employee settles @smoke', async ({ leavePage, stateSeeder }) => {
    let labels: string[] = [];
    let picked: string | null = null;
    await test.step('search entitlements for a live employee', async () => {
      const sample = await stateSeeder.sampleNamedEmployee();
      test.skip(!sample, '@guard-reason: no named employee sample from the live API');
      labels = await leavePage.gotoEntitlements();
      picked = await leavePage.searchEntitlements(`${sample?.firstName} ${sample?.lastName}`);
    });
    await test.step('entitlement criteria and results are shown', async () => {
      expect(labels).toEqual(expect.arrayContaining(['Employee Name', 'Leave Type', 'Leave Period']));
      test.skip(!picked, '@guard-reason: employee name autocomplete offered no match');
      expect(await leavePage.table.countText()).toMatch(/Records Found/);
    });
  });

  test('assign leave form opens with all fields @smoke', async ({ leavePage }) => {
    let labels: string[] = [];
    await test.step('open assign leave', async () => {
      labels = await leavePage.gotoAssign();
    });
    await test.step('all assignment fields are offered', async () => {
      expect(labels).toEqual(
        expect.arrayContaining(['Employee Name', 'Leave Type', 'From Date', 'To Date']),
      );
    });
  });
});
