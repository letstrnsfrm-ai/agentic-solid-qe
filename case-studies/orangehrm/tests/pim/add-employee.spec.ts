import { test, expect } from '@fixtures/app.fixture';
import { PimPage } from '@pages/pim.page';
import { AddEmployeePage } from '@pages/add-employee.page';
import { EmployeeSearch } from '@components/employee-search.component';
import { SideNav } from '@components/side-nav.component';
import { EmployeeBuilder } from '@data/employee.builder';

// The shared demo is heavily loaded by parallel batches; give each test a
// larger budget than the 30s default. Assertions are unchanged.
test.beforeEach(async () => {
  test.setTimeout(90000);
});

test.describe('Add Employee @smoke', () => {
  test('Add Employee form opens from the employee list @p0', async ({ page }) => {
    const pim = new PimPage(page);
    const add = new AddEmployeePage(page);
    await test.step('Open the Employee List', async () => {
      await pim.open();
      await expect(pim.heading).toBeVisible();
    });
    await test.step('Open the Add Employee form', async () => {
      await pim.addButton.click();
    });
    await test.step('The form fields are shown', async () => {
      await expect(page).toHaveURL(/pim\/addEmployee/);
      await expect(page.getByText('Employee Full Name')).toBeVisible();
      await expect(add.firstNameInput).toBeVisible({ timeout: 30000 });
      await expect(add.lastNameInput).toBeVisible();
      await expect(add.employeeIdInput).toBeVisible();
      await expect(add.saveButton).toBeVisible();
    });
  });

  test('empty submit shows Required for first and last name @smoke', async ({ page }) => {
    const add = new AddEmployeePage(page);
    await test.step('Open the Add Employee form', async () => {
      await add.open();
      await expect(add.firstNameInput).toBeVisible({ timeout: 30000 });
    });
    await test.step('Submit with the form empty', async () => {
      // The auto-generated employee id is fetched asynchronously; wait for
      // it to land first, or the empty id adds a third Required message.
      await expect(add.employeeIdInput).not.toHaveValue('', { timeout: 30000 });
      await add.saveButton.click();
    });
    await test.step('Required messages are shown for first and last name, and the form stays open', async () => {
      await expect(add.firstNameError).toContainText('Required');
      await expect(add.lastNameError).toContainText('Required');
      await expect(page).toHaveURL(/pim\/addEmployee/);
    });
  });

  test('create with unique data shows a success toast and the employee appears in the list @p0', async ({ page }) => {
    const employee = EmployeeBuilder.newEmployee();
    const pim = new PimPage(page);
    const add = new AddEmployeePage(page);
    const search = new EmployeeSearch(page);
    const nav = new SideNav(page);
    await test.step('Create an employee with unique data', async () => {
      await add.open();
      await add.createEmployee(employee);
    });
    await test.step('Success toast is shown', async () => {
      await expect(add.successToast).toContainText('Successfully Saved', { timeout: 30000 });
    });
    await test.step('The new employee appears in the Employee List', async () => {
      await nav.goTo('PIM');
      await search.searchByName(employee.firstName);
      await expect(pim.recordCount).toHaveText('(1) Record Found', { timeout: 30000 });
      await expect(pim.rows.first()).toContainText(employee.firstName);
      await expect(pim.rows.first()).toContainText(employee.lastName);
    });
  });

  test('create with a unique employee ID stores that ID @smoke', async ({ page }) => {
    const employee = EmployeeBuilder.newEmployee();
    const pim = new PimPage(page);
    const add = new AddEmployeePage(page);
    const search = new EmployeeSearch(page);
    const nav = new SideNav(page);
    await test.step('Create an employee with a unique employee ID', async () => {
      await add.open();
      await add.createEmployee(employee);
    });
    await test.step('Success toast is shown', async () => {
      await expect(add.successToast).toContainText('Successfully Saved', { timeout: 30000 });
    });
    await test.step('Searching by the new employee ID finds the record', async () => {
      await nav.goTo('PIM');
      await search.searchById(employee.employeeId);
      await expect(pim.recordCount).toHaveText('(1) Record Found', { timeout: 30000 });
      await expect(pim.rows.first()).toContainText(employee.employeeId);
      await expect(pim.rows.first()).toContainText(employee.firstName);
    });
  });

  test('employee details tabs are visible after creating an employee @smoke', async ({ page }) => {
    const employee = EmployeeBuilder.newEmployee();
    const add = new AddEmployeePage(page);
    await test.step('Create an employee with unique data', async () => {
      await add.open();
      await add.createEmployee(employee);
    });
    await test.step('The app lands on the new employee Personal Details page', async () => {
      await expect(page).toHaveURL(/viewPersonalDetails/, { timeout: 30000 });
    });
    await test.step('Employee details tabs are visible', async () => {
      for (const tab of ['Personal Details', 'Contact Details', 'Emergency Contacts', 'Job', 'Qualifications']) {
        await expect(add.detailsTab(tab)).toBeVisible();
      }
    });
  });

  test('search finds the newly created employee by name @regression', async ({ page }) => {
    const employee = EmployeeBuilder.newEmployee();
    const pim = new PimPage(page);
    const add = new AddEmployeePage(page);
    const search = new EmployeeSearch(page);
    const nav = new SideNav(page);
    await test.step('Create an employee with unique data', async () => {
      await add.open();
      await add.createEmployee(employee);
    });
    await test.step('Success toast is shown', async () => {
      await expect(add.successToast).toContainText('Successfully Saved', { timeout: 30000 });
    });
    await test.step('Searching by the new first name finds the employee', async () => {
      await nav.goTo('PIM');
      await search.searchByName(employee.firstName);
      await expect(pim.recordCount).toHaveText('(1) Record Found', { timeout: 30000 });
      await expect(pim.rows.first()).toContainText(employee.firstName);
      await expect(pim.rows.first()).toContainText(employee.lastName);
    });
  });
});
