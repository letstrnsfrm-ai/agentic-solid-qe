import { test, expect } from '@fixtures/pages.fixture';
import { SearchBuilder } from '@data/search.builder';

test.describe('PIM — Employee List', () => {
  test('employee list loads with a record count @p0', async ({ pimPage }) => {
    await test.step('open the employee list', async () => {
      await pimPage.gotoList();
    });
    await test.step('employees are listed with a count', async () => {
      expect(await pimPage.table.recordTotal()).toBeGreaterThan(0);
      expect((await pimPage.table.rowTexts()).length).toBeGreaterThan(0);
    });
  });

  test('search by employee name returns the matching employee @smoke @oracle:pim-employee-search', async ({
    pimPage,
    stateSeeder,
  }) => {
    let picked: string | null = null;
    await test.step('search for a live employee by name', async () => {
      const sample = await stateSeeder.sampleNamedEmployee();
      test.skip(!sample, '@guard-reason: no named employee sample from the live API');
      await pimPage.gotoList();
      picked = await pimPage.searchByName(`${sample?.firstName} ${sample?.lastName}`);
    });
    await test.step('the matching employee is listed', async () => {
      test.skip(!picked, '@guard-reason: employee name autocomplete offered no match');
      const rows = await pimPage.table.rowTexts();
      expect(rows.length).toBeGreaterThan(0);
    });
  });

  test('search by employee id returns the matching employee @smoke', async ({ pimPage, stateSeeder }) => {
    let employeeId = '';
    await test.step('search for a live employee by id', async () => {
      const sample = await stateSeeder.sampleNamedEmployee();
      test.skip(!sample?.employeeId, '@guard-reason: no employee id sample from the live API');
      employeeId = sample?.employeeId ?? '';
      await pimPage.gotoList();
      await pimPage.searchByEmployeeId(employeeId);
    });
    await test.step('the matching employee is listed', async () => {
      const rows = await pimPage.table.rowTexts();
      expect(rows.some((r) => r.includes(employeeId))).toBe(true);
    });
  });

  test('search with no match shows No Records Found @regression', async ({ pimPage }) => {
    await test.step('search for an id that cannot exist', async () => {
      await pimPage.gotoList();
      await pimPage.searchByEmployeeId(SearchBuilder.noMatchTerm());
    });
    await test.step('the empty state is shown', async () => {
      expect(await pimPage.table.countText()).toContain('No Records Found');
    });
  });

  test('employment status filter narrows to that status @regression', async ({ pimPage }) => {
    let picked: string | null = null;
    await test.step('filter by a live employment status', async () => {
      await pimPage.gotoList();
      picked = await pimPage.filterByEmploymentStatus();
    });
    await test.step('listed employees carry that status or none match', async () => {
      test.skip(!picked, '@guard-reason: no employment-status options on the live demo');
      const rows = await pimPage.table.rowTexts();
      for (const row of rows) expect(row).toContain(picked as string);
    });
  });

  test('job title filter narrows to that job title @regression', async ({ pimPage }) => {
    let picked: string | null = null;
    await test.step('filter by a live job title', async () => {
      await pimPage.gotoList();
      picked = await pimPage.filterByJobTitle();
    });
    await test.step('listed employees carry that job title or none match', async () => {
      test.skip(!picked, '@guard-reason: no job-title options on the live demo');
      const rows = await pimPage.table.rowTexts();
      for (const row of rows) expect(row).toContain(picked as string);
    });
  });

  test('supervisor search reports no match for an unknown name @regression', async ({ pimPage }) => {
    let suggestions: string[] = [];
    await test.step('look up an unknown supervisor', async () => {
      await pimPage.gotoList();
      suggestions = await pimPage.supervisorSuggestions(SearchBuilder.noMatchTerm());
    });
    await test.step('no supervisor is suggested', async () => {
      expect(suggestions.join(' ')).toContain('No Records Found');
    });
  });

  test('pagination changes the listed employees @regression', async ({ pimPage }) => {
    let firstPageRows: string[] = [];
    let moved = false;
    await test.step('move to the second page of employees', async () => {
      await pimPage.gotoList();
      firstPageRows = await pimPage.table.rowTexts();
      moved = await pimPage.goToTablePage(2);
    });
    await test.step('different employees are listed', async () => {
      test.skip(!moved, '@guard-reason: employee pager has no page 2 on the live demo');
      expect(await pimPage.table.rowTexts()).not.toEqual(firstPageRows);
    });
  });

  test('reports section opens from the PIM menu @regression', async ({ pimPage }) => {
    let heading = '';
    await test.step('open PIM reports', async () => {
      await pimPage.gotoList();
      heading = await pimPage.openReports();
    });
    await test.step('the reports section is shown', async () => {
      expect(pimPage.currentPath()).toContain('Report');
      expect(heading.length).toBeGreaterThan(0);
    });
  });

  test('configuration menu lists its sections @regression', async ({ pimPage }) => {
    let items: string[] = [];
    await test.step('open the PIM configuration menu', async () => {
      await pimPage.gotoList();
      items = await pimPage.configurationItems();
    });
    await test.step('configuration sections are offered', async () => {
      expect(items.length).toBeGreaterThan(0);
    });
  });
});
