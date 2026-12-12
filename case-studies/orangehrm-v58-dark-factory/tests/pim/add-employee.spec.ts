import { test, expect } from '@fixtures/pages.fixture';
import { EmployeeBuilder, type EmployeeData } from '@data/employee.builder';
import type { PimPage } from '@pages/pim.page';

/** Best-effort removal of a created employee so the shared demo stays clean. */
async function removeCreated(pimPage: PimPage, data: EmployeeData): Promise<void> {
  await pimPage.gotoList().catch(() => undefined);
  await pimPage.searchByEmployeeId(data.employeeId).catch(() => undefined);
  await pimPage.table.deleteRowContaining(data.employeeId).catch(() => undefined);
}

test.describe('PIM — Add Employee', () => {
  test('add employee form opens from the employee list @p0', async ({ pimPage, addEmployeePage }) => {
    await test.step('start adding an employee', async () => {
      await pimPage.gotoList();
      await pimPage.openAddEmployee();
    });
    await test.step('the employee details form is offered', async () => {
      const labels = await addEmployeePage.fieldLabels();
      expect(labels).toEqual(expect.arrayContaining(['Employee Full Name', 'Employee Id']));
    });
  });

  test('empty submit requires first and last name @smoke', async ({ pimPage, addEmployeePage }) => {
    let messages: string[] = [];
    await test.step('submit the empty employee form', async () => {
      await pimPage.gotoList();
      await pimPage.openAddEmployee();
      messages = await addEmployeePage.attemptEmptySave();
    });
    await test.step('both names are flagged as required', async () => {
      expect(messages.filter((m) => m === 'Required')).toHaveLength(2);
    });
  });

  // @safety-exception: creates a unique employee on the shared demo, deleted in finally
  test('create employee opens the new record and lists it @p0 @oracle:pim-add-employee', async ({
    pimPage,
    addEmployeePage,
  }) => {
    const data = EmployeeBuilder.uniqueEmployee();
    try {
      await test.step('create a unique employee', async () => {
        await addEmployeePage.goto();
        await addEmployeePage.createEmployee(data);
      });
      await test.step('the new record is shown and findable in the list', async () => {
        expect(await addEmployeePage.firstNameValue()).toBe(data.firstName);
        await pimPage.gotoList();
        await pimPage.searchByEmployeeId(data.employeeId);
        const rows = await pimPage.table.rowTexts();
        expect(rows.some((r) => r.includes(data.firstName))).toBe(true);
      });
    } finally {
      await removeCreated(pimPage, data);
    }
  });

  // @safety-exception: creates a unique employee on the shared demo, deleted in finally
  test('create with a unique employee id stores that id @smoke', async ({ pimPage, addEmployeePage }) => {
    const data = EmployeeBuilder.uniqueEmployee();
    try {
      await test.step('create a unique employee', async () => {
        await addEmployeePage.goto();
        await addEmployeePage.createEmployee(data);
      });
      await test.step('the stored id matches what was entered', async () => {
        expect(await addEmployeePage.employeeIdValue()).toBe(data.employeeId);
      });
    } finally {
      await removeCreated(pimPage, data);
    }
  });

  // @safety-exception: creates a unique employee on the shared demo, deleted in finally
  test('employee record sections are visible after creating @smoke', async ({ pimPage, addEmployeePage }) => {
    const data = EmployeeBuilder.uniqueEmployee();
    try {
      await test.step('create a unique employee', async () => {
        await addEmployeePage.goto();
        await addEmployeePage.createEmployee(data);
      });
      await test.step('the record sections are offered', async () => {
        const tabs = await addEmployeePage.detailsTabNames();
        expect(tabs).toEqual(expect.arrayContaining(['Personal Details', 'Contact Details', 'Job']));
      });
    } finally {
      await removeCreated(pimPage, data);
    }
  });

  // @safety-exception: creates a unique employee on the shared demo, deleted in finally
  test('search finds the newly created employee by name @regression', async ({ pimPage, addEmployeePage }) => {
    const data = EmployeeBuilder.uniqueEmployee();
    try {
      await test.step('create a unique employee', async () => {
        await addEmployeePage.goto();
        await addEmployeePage.createEmployee(data);
      });
      await test.step('searching by name finds the new employee', async () => {
        await pimPage.gotoList();
        const picked = await pimPage.searchByName(data.fullName);
        expect(picked).toContain(data.firstName);
        const rows = await pimPage.table.rowTexts();
        expect(rows.some((r) => r.includes(data.lastName))).toBe(true);
      });
    } finally {
      await removeCreated(pimPage, data);
    }
  });
});
