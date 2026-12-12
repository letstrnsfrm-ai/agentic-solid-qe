import { test, expect } from '@fixtures/pages.fixture';

test.describe('Admin — System Users', () => {
  test('system users list loads with a record count @p0', async ({ adminPage }) => {
    await test.step('open the system users list', async () => {
      await adminPage.gotoUsers();
    });
    await test.step('users are listed with a count', async () => {
      expect(await adminPage.table.recordTotal()).toBeGreaterThan(0);
      expect((await adminPage.table.rowTexts()).length).toBeGreaterThan(0);
    });
  });

  test('search by username returns the matching user @smoke @oracle:admin-user-search', async ({
    adminPage,
    stateSeeder,
  }) => {
    let username = '';
    await test.step('read a live username, then search for it', async () => {
      username = (await stateSeeder.sampleUsername()) ?? '';
      test.skip(!username, '@guard-reason: no system user sample from the live API');
      await adminPage.gotoUsers();
      await adminPage.searchByUsername(username);
    });
    await test.step('the matching user is listed', async () => {
      const rows = await adminPage.table.rowTexts();
      expect(rows.some((r) => r.includes(username))).toBe(true);
    });
  });

  test('filter by user role returns only that role @smoke', async ({ adminPage }) => {
    let picked: string | null = null;
    await test.step('filter the list by a live role value', async () => {
      await adminPage.gotoUsers();
      picked = await adminPage.filterByRole();
    });
    await test.step('every listed user carries that role', async () => {
      test.skip(!picked, '@guard-reason: no user-role options on the live demo');
      const rows = await adminPage.table.rowTexts();
      for (const row of rows) expect(row).toContain(picked as string);
    });
  });

  test('filter by status returns only that status @smoke', async ({ adminPage }) => {
    let picked: string | null = null;
    await test.step('filter the list by a live status value', async () => {
      await adminPage.gotoUsers();
      picked = await adminPage.filterByStatus('Enabled');
    });
    await test.step('every listed user carries that status', async () => {
      test.skip(!picked, '@guard-reason: Enabled status not offered on the live demo');
      const rows = await adminPage.table.rowTexts();
      expect(rows.length).toBeGreaterThan(0);
      for (const row of rows) expect(row).toContain('Enabled');
    });
  });

  test('reset clears filters back to the full list @smoke', async ({ adminPage }) => {
    let fullTotal = 0;
    await test.step('filter, then reset', async () => {
      await adminPage.gotoUsers();
      fullTotal = await adminPage.table.recordTotal();
      await adminPage.filterByStatus('Enabled');
      await adminPage.resetFilters();
    });
    await test.step('the full list is restored', async () => {
      expect(await adminPage.table.recordTotal()).toBe(fullTotal);
    });
  });

  test('add user form opens with all fields @regression', async ({ adminPage }) => {
    await test.step('start adding a user', async () => {
      await adminPage.gotoUsers();
      await adminPage.openAddUser();
    });
    await test.step('all account fields are offered', async () => {
      const labels = await adminPage.addUserFieldLabels();
      expect(labels).toEqual(
        expect.arrayContaining(['User Role', 'Employee Name', 'Status', 'Username', 'Password', 'Confirm Password']),
      );
    });
  });

  test('add user validation invariant: five Required plus password mismatch @regression', async ({ adminPage }) => {
    let messages: string[] = [];
    await test.step('submit the empty add-user form', async () => {
      await adminPage.gotoUsers();
      await adminPage.openAddUser();
      messages = await adminPage.attemptEmptyAddUser();
    });
    await test.step('the known validation invariant holds', async () => {
      expect(messages.filter((m) => m === 'Required')).toHaveLength(5);
      expect(messages).toContain('Passwords do not match');
    });
  });
});
