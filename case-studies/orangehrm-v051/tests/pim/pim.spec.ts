import { test, expect } from '@fixtures/app.fixture';
import { OrangeHrmDataBuilder } from '@data/orangehrm.builder';

test.use({ storageState: '.auth/standard.json' });

test.describe('OrangeHRM PIM Employee Management [@smoke @regression]', () => {
  test('PIM Employee List renders Employee Information filter and table rows @p0 @smoke', async ({ pimPage }) => {
    const data = OrangeHrmDataBuilder.pimExpectations();
    await test.step('Navigate to PIM Employee List', async () => {
      await pimPage.openEmployeeList();
    });
    await test.step('Verify Employee Information heading and populated employee rows', async () => {
      await expect(pimPage.employeeInfoHeading).toBeVisible();
      await expect(pimPage.tableRows.first()).toBeVisible();
      await expect(pimPage.recordsFoundHeader).toContainText(data.recordsFoundRe);
    });
  });

  test('API-seeded employee is searchable by Employee Id in PIM and auto-cleaned on teardown @p0 @smoke', async ({
    pimPage,
    employeeSeeder,
  }) => {
    const seeded = await test.step('Seed isolated employee via OrangeHRM API v2', async () => {
      return employeeSeeder.seed();
    });
    await test.step('Search seeded employee by Employee Id in PIM UI', async () => {
      await pimPage.openEmployeeList();
      await pimPage.searchByEmployeeId(seeded.employeeId);
    });
    await test.step('Verify seeded employee appears in search results', async () => {
      await expect(pimPage.tableRows).toHaveCount(1);
      await expect(pimPage.tableRows.first()).toContainText(seeded.firstName);
    });
  });

  test('Add Employee form shows Required errors when submitted empty @regression', async ({ pimPage }) => {
    const data = OrangeHrmDataBuilder.pimExpectations();
    await test.step('Open Add Employee form and submit without names', async () => {
      await pimPage.openAddEmployee();
      await expect(pimPage.addEmployeeHeading).toBeVisible();
      await pimPage.saveButton.click();
    });
    await test.step('Verify Required validation messages appear for First Name and Last Name', async () => {
      await expect(pimPage.fieldErrors).toHaveCount(2);
      await expect(pimPage.fieldErrors.first()).toHaveText(data.requiredMessage);
      await expect(pimPage.fieldErrors.last()).toHaveText(data.requiredMessage);
    });
  });

  test('Reset action clears Employee Id search filter @regression', async ({ pimPage }) => {
    const data = OrangeHrmDataBuilder.pimExpectations();
    await test.step('Enter filter value and reset PIM Employee List filters', async () => {
      await pimPage.openEmployeeList();
      await pimPage.employeeIdInput.fill(data.addHeading);
      await pimPage.resetButton.click();
    });
    await test.step('Verify Employee Id input is cleared', async () => {
      await expect(pimPage.employeeIdInput).toHaveValue('');
    });
  });
});
