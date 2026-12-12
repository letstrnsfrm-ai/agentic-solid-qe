import { test, expect } from '@fixtures/pages.fixture';

test.describe('Directory', () => {
  test('directory employee cards render @p0 @oracle:directory-employee-cards', async ({ directoryPage }) => {
    await test.step('open the directory', async () => {
      await directoryPage.goto();
    });
    await test.step('employee cards are listed with a count', async () => {
      expect(await directoryPage.table.recordTotal()).toBeGreaterThan(0);
      const cards = await directoryPage.cardTexts();
      expect(cards.length).toBeGreaterThan(0);
    });
  });

  test('search directory by employee name @smoke', async ({ directoryPage, stateSeeder }) => {
    let picked: string | null = null;
    await test.step('search for a live employee', async () => {
      const sample = await stateSeeder.sampleNamedEmployee();
      test.skip(!sample, '@guard-reason: no named employee sample from the live API');
      await directoryPage.goto();
      picked = await directoryPage.searchByName(`${sample?.firstName} ${sample?.lastName}`);
    });
    await test.step('matching cards remain', async () => {
      test.skip(!picked, '@guard-reason: employee name autocomplete offered no match');
      expect(await directoryPage.table.recordTotal()).toBeGreaterThan(0);
      expect((await directoryPage.cardTexts()).length).toBeGreaterThan(0);
    });
  });

  test('search directory by job title @smoke', async ({ directoryPage }) => {
    let picked: string | null = null;
    await test.step('filter by a live job title', async () => {
      await directoryPage.goto();
      picked = await directoryPage.filterByJobTitle();
    });
    await test.step('the filtered directory settles with a count', async () => {
      test.skip(!picked, '@guard-reason: no job-title options on the live demo');
      expect(await directoryPage.table.countText()).toMatch(/Records Found/);
    });
  });

  test('search directory by location @smoke', async ({ directoryPage }) => {
    let picked: string | null = null;
    await test.step('filter by a live location', async () => {
      await directoryPage.goto();
      picked = await directoryPage.filterByLocation();
    });
    await test.step('the filtered directory settles with a count', async () => {
      test.skip(!picked, '@guard-reason: no location options on the live demo');
      expect(await directoryPage.table.countText()).toMatch(/Records Found/);
    });
  });

  test('reset clears directory filters @regression', async ({ directoryPage }) => {
    let fullTotal = 0;
    await test.step('filter, then reset', async () => {
      await directoryPage.goto();
      fullTotal = await directoryPage.table.recordTotal();
      await directoryPage.filterByJobTitle();
      await directoryPage.resetFilters();
    });
    await test.step('the full directory is restored', async () => {
      expect(await directoryPage.table.recordTotal()).toBe(fullTotal);
    });
  });

  test('directory card shows employee details @regression', async ({ directoryPage }) => {
    await test.step('open the directory', async () => {
      await directoryPage.goto();
    });
    await test.step('the first card carries employee detail text', async () => {
      const cards = await directoryPage.cardTexts();
      test.skip(cards.length === 0, '@guard-reason: directory has no cards on the live demo');
      expect(cards[0].length).toBeGreaterThan(2);
    });
  });
});
