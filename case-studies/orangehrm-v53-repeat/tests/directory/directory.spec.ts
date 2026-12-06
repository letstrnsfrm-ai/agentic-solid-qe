import { test, expect } from '@fixtures/app.fixture';

// See My Info spec: shared-demo slowness under concurrent load needs
// headroom above the 30s default test timeout. Assertion and
// action/navigation timeouts are unchanged.
test.describe.configure({ timeout: 120000 });

test.describe('Directory @smoke', () => {
  test('Directory loads into a definitive state @p0', async ({ dashboardPage, sideNav, directoryPage }) => {
    await test.step('Open Directory from the side navigation', async () => {
      await dashboardPage.open();
      await sideNav.goTo('Directory');
    });
    await test.step('Directory list loads with a definitive state', async () => {
      // Probed 5 Dec 2026 (twice): the default view is EMPTY ("No
      // Records Found", 0 cards) — but v1 saw it load 3→26 cards during
      // the day, so the default state itself moves. The test asserts the
      // page loads into one definitive state or the other, and records
      // which one it was, instead of asserting a record count that the
      // demo does not guarantee.
      await expect(directoryPage.heading).toBeVisible();
      await expect(directoryPage.employeeInput).toBeVisible();
      await expect(directoryPage.searchButton).toBeVisible();
      const cards = await directoryPage.cards.count();
      await test.info().attach('directory-default-state.json', {
        body: Buffer.from(JSON.stringify({ cards }, null, 2), 'utf8'),
        contentType: 'application/json',
      });
      if (cards === 0) {
        await expect(directoryPage.noRecords.first()).toBeVisible();
      } else {
        await expect(directoryPage.recordCount.first()).toBeVisible();
      }
    });
  });

  test('search Directory by employee name @smoke', async ({ dashboardPage, sideNav, directoryPage }) => {
    // The shared demo renames the persona without warning, so the search
    // uses the name read live from the user menu, never a hardcoded one.
    let menuName = '';
    let picked = '';
    await test.step('Read the current persona name from the user menu', async () => {
      await dashboardPage.open();
      menuName = await dashboardPage.personaName();
      expect(menuName.length).toBeGreaterThan(0);
    });
    await test.step('Open Directory and search by employee name', async () => {
      await sideNav.goTo('Directory');
      await directoryPage.searchByEmployee(menuName.split(/\s+/)[0], menuName);
      // The rendered option carries the middle name when one exists
      // ("manda akhil user"), so the card is matched on the picked value.
      picked = await directoryPage.employeeFilterValue();
      await directoryPage.search();
    });
    await test.step('Only the matching employee card is shown', async () => {
      // Single result renders singular: "(1) Record Found" (probed live).
      await expect(directoryPage.recordCount.first()).toHaveText('(1) Record Found', { timeout: 20000 });
      await expect(directoryPage.card(picked)).toBeVisible();
    });
  });

  test('search Directory by Job Title @smoke', async ({ dashboardPage, sideNav, directoryPage }) => {
    let jobTitle = '';
    await test.step('Open Directory and read the live Job Title options', async () => {
      await dashboardPage.open();
      await sideNav.goTo('Directory');
      const options = (await directoryPage.searchDropdownOptions('Job Title')).filter(
        (option) => option !== '-- Select --',
      );
      test.skip(options.length === 0, 'Job Title dropdown offers no title right now');
      jobTitle = options[0];
    });
    await test.step('Filter by the job title', async () => {
      await directoryPage.selectJobTitle(jobTitle);
      await directoryPage.search();
    });
    await test.step('Matching cards show that job title, or the list is empty', async () => {
      const count = await directoryPage.cards.count();
      if (count === 0) {
        await expect(directoryPage.noRecords.first()).toBeVisible();
      } else {
        for (let i = 0; i < count; i++) {
          await expect(directoryPage.cardSubtitle(directoryPage.cards.nth(i))).toHaveText(jobTitle);
        }
      }
    });
  });

  test('search Directory by Location @smoke', async ({ dashboardPage, sideNav, directoryPage }) => {
    let location = '';
    await test.step('Open Directory and read the live Location options', async () => {
      await dashboardPage.open();
      await sideNav.goTo('Directory');
      const options = (await directoryPage.searchDropdownOptions('Location')).filter(
        (option) => option !== '-- Select --',
      );
      test.skip(options.length === 0, 'Location dropdown offers no location right now');
      location = options[0];
    });
    await test.step('Filter by the location', async () => {
      await directoryPage.selectLocation(location);
      await directoryPage.search();
    });
    await test.step('Matching cards are at that location, or the list is empty', async () => {
      const count = await directoryPage.cards.count();
      if (count === 0) {
        await expect(directoryPage.noRecords.first()).toBeVisible();
      } else {
        for (let i = 0; i < count; i++) {
          await expect(directoryPage.cardBody(directoryPage.cards.nth(i))).toContainText(location);
        }
      }
    });
  });

  test('Reset clears Directory filters @regression', async ({ dashboardPage, sideNav, directoryPage }) => {
    let menuName = '';
    let defaultCards = 0;
    await test.step('Open Directory and note the default card count', async () => {
      await dashboardPage.open();
      menuName = await dashboardPage.personaName();
      await sideNav.goTo('Directory');
      await expect(directoryPage.heading).toBeVisible();
      defaultCards = await directoryPage.cards.count();
    });
    await test.step('Filter down to one employee', async () => {
      await directoryPage.searchByEmployee(menuName.split(/\s+/)[0], menuName);
      await directoryPage.search();
      await expect(directoryPage.recordCount.first()).toHaveText('(1) Record Found', { timeout: 20000 });
    });
    await test.step('Reset restores the default list', async () => {
      await directoryPage.reset();
      expect(await directoryPage.employeeFilterValue()).toBe('');
      expect(await directoryPage.cards.count()).toBe(defaultCards);
    });
  });

  test('Directory result card shows job title and location @regression', async ({ dashboardPage, sideNav, directoryPage }) => {
    let menuName = '';
    let picked = '';
    await test.step('Open Directory and search for the current persona', async () => {
      await dashboardPage.open();
      menuName = await dashboardPage.personaName();
      await sideNav.goTo('Directory');
      await directoryPage.searchByEmployee(menuName.split(/\s+/)[0], menuName);
      picked = await directoryPage.employeeFilterValue();
      await directoryPage.search();
      await expect(directoryPage.recordCount.first()).toHaveText('(1) Record Found', { timeout: 20000 });
    });
    await test.step('The persona card shows a job title and location', async () => {
      // The persona's title/location move with the demo dataset, so the
      // test asserts the card carries both fields, and records the values.
      const card = directoryPage.card(picked);
      await expect(card).toBeVisible();
      const subtitle = (await directoryPage.cardSubtitle(card).textContent())?.trim() ?? '';
      const body = (await directoryPage.cardBody(card).textContent())?.trim() ?? '';
      expect(subtitle.length).toBeGreaterThan(0);
      expect(body.length).toBeGreaterThan(0);
      await test.info().attach('directory-persona-card.json', {
        body: Buffer.from(JSON.stringify({ picked, subtitle, body }, null, 2), 'utf8'),
        contentType: 'application/json',
      });
    });
  });
});
