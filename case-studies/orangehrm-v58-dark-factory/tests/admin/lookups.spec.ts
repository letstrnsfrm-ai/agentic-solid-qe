import { test, expect } from '@fixtures/pages.fixture';

test.describe('Admin — Lookups', () => {
  test('job titles list loads with records @regression', async ({ adminPage }) => {
    let heading = '';
    await test.step('open job titles from the Admin menu', async () => {
      await adminPage.gotoUsers();
      heading = await adminPage.openJobTitles();
    });
    await test.step('job titles are listed', async () => {
      expect(heading).toContain('Job Titles');
      expect(await adminPage.table.recordTotal()).toBeGreaterThan(0);
    });
  });

  test('organization locations list loads @regression', async ({ adminPage }) => {
    let heading = '';
    await test.step('open locations from the Admin menu', async () => {
      await adminPage.gotoUsers();
      heading = await adminPage.openLocations();
    });
    await test.step('locations are listed', async () => {
      expect(heading).toContain('Locations');
      expect(await adminPage.table.recordTotal()).toBeGreaterThan(0);
    });
  });

  test('qualifications skills list loads @regression', async ({ adminPage }) => {
    let heading = '';
    await test.step('open skills from the Admin menu', async () => {
      await adminPage.gotoUsers();
      heading = await adminPage.openSkills();
    });
    await test.step('skills are listed', async () => {
      expect(heading).toContain('Skills');
      expect(await adminPage.table.recordTotal()).toBeGreaterThan(0);
    });
  });

  test('nationalities list loads @regression', async ({ adminPage }) => {
    let heading = '';
    await test.step('open nationalities from the Admin menu', async () => {
      await adminPage.gotoUsers();
      heading = await adminPage.openNationalities();
    });
    await test.step('nationalities are listed', async () => {
      expect(heading).toContain('Nationalities');
      expect(await adminPage.table.recordTotal()).toBeGreaterThan(0);
    });
  });

  test('nationalities second page changes the listed rows @regression', async ({ adminPage }) => {
    let firstPageRows: string[] = [];
    let moved = false;
    await test.step('move to the second page of nationalities', async () => {
      await adminPage.gotoNationalities();
      firstPageRows = await adminPage.table.rowTexts();
      moved = await adminPage.goToTablePage(2);
    });
    await test.step('different nationalities are listed', async () => {
      test.skip(!moved, '@guard-reason: nationalities pager has no page 2 on the live demo');
      const secondPageRows = await adminPage.table.rowTexts();
      expect(secondPageRows).not.toEqual(firstPageRows);
    });
  });
});
