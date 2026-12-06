import { test, expect } from '@fixtures/app.fixture';
import { EmployeeBuilder } from '@data/employee.builder';

// The shared demo is heavily loaded by parallel batches; give each test a
// larger budget than the 30s default. Assertions are unchanged.
test.describe.configure({ timeout: 120000 });

test.describe('Add Employee @smoke', () => {
  test('Add Employee form opens from the employee list @p0', async ({ page, pimPage, addEmployeePage }) => {
    await test.step('Open the Employee List', async () => {
      await pimPage.open();
      await expect(pimPage.heading).toBeVisible({ timeout: 30000 });
    });
    await test.step('Open the Add Employee form', async () => {
      await pimPage.addButton.click();
    });
    await test.step('The form fields are shown', async () => {
      await expect(page).toHaveURL(/pim\/addEmployee/);
      await expect(page.getByText('Employee Full Name')).toBeVisible();
      await expect(addEmployeePage.firstNameInput).toBeVisible({ timeout: 30000 });
      await expect(addEmployeePage.lastNameInput).toBeVisible();
      await expect(addEmployeePage.employeeIdInput).toBeVisible();
      await expect(addEmployeePage.saveButton).toBeVisible();
    });
  });

  test('empty submit shows Required for first and last name @smoke', async ({ page, addEmployeePage }) => {
    await test.step('Open the Add Employee form', async () => {
      await addEmployeePage.open();
      await expect(addEmployeePage.firstNameInput).toBeVisible({ timeout: 30000 });
    });
    await test.step('Submit with the form empty', async () => {
      // The auto-generated employee id is fetched asynchronously; wait for
      // it to land first, or the empty id adds a third Required message.
      await expect(addEmployeePage.employeeIdInput).not.toHaveValue('', { timeout: 30000 });
      await addEmployeePage.saveButton.click();
    });
    await test.step('Required messages are shown for first and last name, and the form stays open', async () => {
      await expect(addEmployeePage.firstNameError).toContainText('Required');
      await expect(addEmployeePage.lastNameError).toContainText('Required');
      await expect(page).toHaveURL(/pim\/addEmployee/);
    });
  });

  test('create with unique data shows a success toast and the employee appears in the list @p0', async ({ pimPage, addEmployeePage, employeeSearch }) => {
    const employee = EmployeeBuilder.newEmployee();
    await test.step('Create an employee with unique data', async () => {
      await addEmployeePage.open();
      await addEmployeePage.createEmployee(employee);
    });
    await test.step('Success toast is shown', async () => {
      await expect(addEmployeePage.successToast).toContainText('Successfully Saved', { timeout: 30000 });
    });
    await test.step('The new employee appears in the Employee List', async () => {
      await pimPage.open();
      await employeeSearch.searchByName(`${employee.firstName} ${employee.middleName} ${employee.lastName}`);
      await expect(pimPage.recordCount).toHaveText('(1) Record Found', { timeout: 30000 });
      await expect(pimPage.rows.first()).toContainText(employee.firstName);
      await expect(pimPage.rows.first()).toContainText(employee.lastName);
    });
  });

  test('create with a unique employee ID stores that ID @smoke', async ({ pimPage, addEmployeePage, employeeSearch }) => {
    const employee = EmployeeBuilder.newEmployee();
    await test.step('Create an employee with a unique employee ID', async () => {
      await addEmployeePage.open();
      await addEmployeePage.createEmployee(employee);
    });
    await test.step('Success toast is shown', async () => {
      await expect(addEmployeePage.successToast).toContainText('Successfully Saved', { timeout: 30000 });
    });
    await test.step('Searching by the new employee ID finds the record', async () => {
      await pimPage.open();
      await employeeSearch.searchById(employee.employeeId);
      await expect(pimPage.recordCount).toHaveText('(1) Record Found', { timeout: 30000 });
      await expect(pimPage.rows.first()).toContainText(employee.employeeId);
      await expect(pimPage.rows.first()).toContainText(employee.firstName);
    });
  });

  test('employee details tabs are visible after creating an employee @smoke', async ({ page, addEmployeePage }) => {
    const employee = EmployeeBuilder.newEmployee();
    await test.step('Create an employee with unique data', async () => {
      await addEmployeePage.open();
      await addEmployeePage.createEmployee(employee);
    });
    await test.step('The app lands on the new employee Personal Details page', async () => {
      await expect(page).toHaveURL(/viewPersonalDetails/, { timeout: 30000 });
    });
    await test.step('Employee details tabs are visible', async () => {
      for (const tab of ['Personal Details', 'Contact Details', 'Emergency Contacts', 'Job', 'Qualifications']) {
        await expect(addEmployeePage.detailsTab(tab)).toBeVisible();
      }
    });
  });

  test('search finds the newly created employee by name @regression', async ({ pimPage, addEmployeePage, employeeSearch }) => {
    const employee = EmployeeBuilder.newEmployee();
    await test.step('Create an employee with unique data', async () => {
      await addEmployeePage.open();
      await addEmployeePage.createEmployee(employee);
    });
    await test.step('Success toast is shown', async () => {
      await expect(addEmployeePage.successToast).toContainText('Successfully Saved', { timeout: 30000 });
    });
    await test.step('Searching by the new first name finds the employee', async () => {
      await pimPage.open();
      await employeeSearch.searchByName(`${employee.firstName} ${employee.middleName} ${employee.lastName}`);
      await expect(pimPage.recordCount).toHaveText('(1) Record Found', { timeout: 30000 });
      await expect(pimPage.rows.first()).toContainText(employee.firstName);
      await expect(pimPage.rows.first()).toContainText(employee.lastName);
    });
  });
});
