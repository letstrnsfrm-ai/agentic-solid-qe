import { test, expect } from '@fixtures/pages.fixture';

test.describe('Dashboard', () => {
  test('dashboard widgets render for the admin persona @p0 @oracle:dashboard-widgets-render', async ({
    dashboardPage,
  }) => {
    await test.step('open the Dashboard', async () => {
      await dashboardPage.goto();
    });
    await test.step('the core widgets are present', async () => {
      const titles = await dashboardPage.widgetTitles();
      expect(titles).toContain('Time at Work');
      expect(titles).toContain('My Actions');
      expect(titles).toContain('Quick Launch');
    });
  });

  test('Time at Work shows the attendance state @smoke', async ({ dashboardPage }) => {
    await test.step('open the Dashboard', async () => {
      await dashboardPage.goto();
    });
    await test.step('attendance state for today is shown', async () => {
      const state = await dashboardPage.timeAtWorkState();
      expect(state).toContain('Today');
      expect(state).toMatch(/Punched (In|Out)/);
    });
  });

  test('My Actions lists its current state @smoke', async ({ dashboardPage }) => {
    await test.step('open the Dashboard', async () => {
      await dashboardPage.goto();
    });
    await test.step('pending actions or the empty state are shown', async () => {
      const state = await dashboardPage.myActionsState();
      expect(state.length).toBeGreaterThan('My Actions'.length);
    });
  });

  test('Quick Launch offers shortcuts or an honest empty state @smoke', async ({ dashboardPage }) => {
    await test.step('open the Dashboard', async () => {
      await dashboardPage.goto();
    });
    await test.step('shortcuts match the live demo state', async () => {
      const items = await dashboardPage.quickLaunchItems();
      const known = ['Assign Leave', 'Leave List', 'Timesheets', 'Apply Leave', 'My Leave', 'My Timesheet'];
      for (const item of items) {
        expect(known.some((k) => item.includes(k))).toBe(true);
      }
    });
  });

  test('user menu shows the logged-in persona name @smoke', async ({ dashboardPage, sideNav }) => {
    await test.step('open the Dashboard', async () => {
      await dashboardPage.goto();
    });
    await test.step('a persona name is shown (read live, never assumed)', async () => {
      const name = await sideNav.personaMenuName();
      expect(name.length).toBeGreaterThan(1);
    });
  });

  test('Buzz Latest Posts widget renders on the Dashboard @smoke', async ({ dashboardPage }) => {
    await test.step('open the Dashboard', async () => {
      await dashboardPage.goto();
    });
    await test.step('the latest-posts widget is present', async () => {
      const text = await dashboardPage.widgetText('Buzz Latest Posts');
      expect(text).toContain('Buzz Latest Posts');
    });
  });

  test('side navigation lists all twelve modules @regression', async ({ dashboardPage, sideNav }) => {
    await test.step('open the Dashboard', async () => {
      await dashboardPage.goto();
    });
    await test.step('every module is reachable from navigation', async () => {
      const modules = await sideNav.moduleNames();
      expect(modules).toEqual(
        expect.arrayContaining([
          'Admin', 'PIM', 'Leave', 'Time', 'Recruitment', 'My Info',
          'Performance', 'Dashboard', 'Directory', 'Maintenance', 'Claim', 'Buzz',
        ]),
      );
    });
  });

  test('side navigation search narrows the module list @regression', async ({ dashboardPage, sideNav }) => {
    await test.step('open the Dashboard', async () => {
      await dashboardPage.goto();
    });
    await test.step('searching narrows navigation to matching modules', async () => {
      const matches = await sideNav.searchModules('Recruit');
      expect(matches).toContain('Recruitment');
      expect(matches).not.toContain('Buzz');
    });
  });
});
