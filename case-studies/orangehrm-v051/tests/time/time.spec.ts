import { test, expect } from '@fixtures/app.fixture';
import { Wave2DataBuilder } from '@data/wave2.builder';

test.use({ storageState: '.auth/standard.json' });

test.describe('OrangeHRM Time & Attendance Module [@smoke @regression]', () => {
  test('Employee Timesheets renders Select Employee form and View control @p0 @smoke', async ({ timePage }) => {
    const data = Wave2DataBuilder.time();
    await test.step('Open Employee Timesheets page', async () => {
      await timePage.openEmployeeTimesheets();
    });
    await test.step('Verify Time topbar, Select Employee heading, and employee hint input', async () => {
      await expect(timePage.topbar.pageTitleHeading).toContainText(data.topbarTitle);
      await expect(timePage.mainHeading).toContainText(data.selectEmployeeHeading);
      await expect(timePage.employeeHintInput).toBeVisible();
    });
  });

  test('Submitting empty Employee Timesheet lookup shows Required validation @regression', async ({ timePage }) => {
    const data = Wave2DataBuilder.time();
    await test.step('Open Employee Timesheets and submit empty employee name', async () => {
      await timePage.openEmployeeTimesheets();
      await timePage.viewButton.click();
    });
    await test.step('Verify Required validation error appears', async () => {
      await expect(timePage.fieldErrors.first()).toHaveText(data.requiredMessage);
    });
  });

  test('My Timesheet view loads with My Timesheet heading @smoke @regression', async ({ timePage }) => {
    const data = Wave2DataBuilder.time();
    await test.step('Open My Timesheet view', async () => {
      await timePage.openMyTimesheet();
    });
    await test.step('Verify My Timesheet heading is visible', async () => {
      await expect(timePage.mainHeading).toContainText(data.myTimesheetHeading);
    });
  });

  test('My Attendance Records view loads with filter heading @regression', async ({ timePage }) => {
    const data = Wave2DataBuilder.time();
    await test.step('Open My Attendance Records view', async () => {
      await timePage.openMyAttendanceRecords();
    });
    await test.step('Verify My Attendance Records heading is visible', async () => {
      await expect(timePage.mainHeading).toContainText(data.myAttendanceHeading);
    });
  });

  test('Project Info Customers and Projects views render management tables @regression', async ({ timePage }) => {
    const data = Wave2DataBuilder.time();
    await test.step('Open Customers view and verify heading and Add action', async () => {
      await timePage.openCustomers();
      await expect(timePage.mainHeading).toContainText(data.customersHeading);
      await expect(timePage.addButton).toBeVisible();
    });
    await test.step('Open Projects view and verify heading', async () => {
      await timePage.openProjects();
      await expect(timePage.mainHeading).toContainText(data.projectsHeading);
    });
  });
});
