import { test, expect } from '@fixtures/pages.fixture';

test.describe('Time', () => {
  test('timesheets list loads with records @p0 @oracle:time-timesheet-list', async ({ timePage }) => {
    await test.step('open employee timesheets', async () => {
      await timePage.gotoTimesheets();
    });
    await test.step('timesheets are listed with a count', async () => {
      expect(await timePage.table.recordTotal()).toBeGreaterThan(0);
      expect((await timePage.table.rowTexts()).length).toBeGreaterThan(0);
    });
  });

  test('viewing a timesheet opens its detail @smoke', async ({ timePage }) => {
    let opened = false;
    await test.step('open the first listed timesheet', async () => {
      await timePage.gotoTimesheets();
      opened = await timePage.viewFirstTimesheet();
    });
    await test.step('the timesheet detail is shown', async () => {
      test.skip(!opened, '@guard-reason: no timesheets listed on the live demo');
      expect(timePage.currentPath()).toMatch(/timesheet/i);
    });
  });

  test('attendance punch screen loads @smoke', async ({ timePage }) => {
    let body = '';
    await test.step('open the punch screen', async () => {
      body = await timePage.gotoPunch();
    });
    await test.step('the current punch state is offered', async () => {
      expect(body).toMatch(/Punch (In|Out)/);
    });
  });

  test('my timesheet loads with its period @p0', async ({ timePage }) => {
    let body = '';
    await test.step('open my timesheet', async () => {
      body = await timePage.gotoMyTimesheet();
    });
    await test.step('the timesheet period is shown', async () => {
      expect(body).toContain('Timesheet Period');
    });
  });

  test('project customers list loads with records @smoke', async ({ timePage }) => {
    await test.step('open project customers', async () => {
      await timePage.gotoCustomers();
    });
    await test.step('customers are listed with a count', async () => {
      expect(await timePage.table.recordTotal()).toBeGreaterThan(0);
    });
  });

  test('projects list loads with records @smoke', async ({ timePage }) => {
    await test.step('open projects', async () => {
      await timePage.gotoProjects();
    });
    await test.step('projects are listed with a count', async () => {
      expect(await timePage.table.recordTotal()).toBeGreaterThan(0);
    });
  });

  test('project report criteria load @regression', async ({ timePage }) => {
    let body = '';
    await test.step('open the project report', async () => {
      body = await timePage.gotoProjectReport();
    });
    await test.step('report criteria are offered', async () => {
      expect(body).toContain('Project Name');
      expect(body).toContain('Project Date Range');
    });
  });

  test('timesheets search by employee name @regression', async ({ timePage }) => {
    let picked: string | null = null;
    await test.step('search timesheets for the first listed employee', async () => {
      await timePage.gotoTimesheets();
      const employee = await timePage.firstTimesheetEmployee();
      test.skip(!employee, '@guard-reason: no timesheet employee to sample on the live demo');
      picked = await timePage.searchTimesheetsByEmployee(employee);
    });
    await test.step('matching timesheets remain listed', async () => {
      test.skip(!picked, '@guard-reason: employee name autocomplete offered no match');
      expect(await timePage.table.recordTotal()).toBeGreaterThan(0);
    });
  });
});
