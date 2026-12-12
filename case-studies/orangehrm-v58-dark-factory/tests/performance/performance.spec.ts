import { test, expect } from '@fixtures/pages.fixture';
import { SearchBuilder } from '@data/search.builder';

test.describe('Performance', () => {
  test('manage reviews reaches a definitive state @p0 @oracle:performance-reviews-state', async ({
    performancePage,
  }) => {
    await test.step('open manage reviews', async () => {
      await performancePage.gotoReviews();
    });
    await test.step('reviews or the empty state are shown with a count', async () => {
      expect(await performancePage.table.countText()).toMatch(/Records Found/);
    });
  });

  test('search reviews by employee settles @smoke', async ({ performancePage, stateSeeder }) => {
    let picked: string | null = null;
    await test.step('search reviews for a live employee', async () => {
      const sample = await stateSeeder.sampleNamedEmployee();
      test.skip(!sample, '@guard-reason: no named employee sample from the live API');
      await performancePage.gotoReviews();
      picked = await performancePage.searchReviewsByEmployee(`${sample?.firstName} ${sample?.lastName}`);
    });
    await test.step('the filtered list settles with a count', async () => {
      test.skip(!picked, '@guard-reason: employee name autocomplete offered no match');
      expect(await performancePage.table.countText()).toMatch(/Records Found/);
    });
  });

  test('my trackers load with a count @smoke', async ({ performancePage }) => {
    let count = '';
    await test.step('open my trackers', async () => {
      count = await performancePage.gotoMyTrackers();
    });
    await test.step('trackers or the empty state are shown', async () => {
      expect(count).toMatch(/Records? Found/);
    });
  });

  test('employee trackers load @smoke', async ({ performancePage }) => {
    let body = '';
    await test.step('open employee trackers', async () => {
      body = await performancePage.gotoEmployeeTrackers();
    });
    await test.step('the trackers section is shown', async () => {
      expect(body).toContain('Performance Trackers');
    });
  });

  test('configure menu opens the KPIs list @regression', async ({ performancePage }) => {
    let count = '';
    await test.step('open KPIs from the configure menu', async () => {
      await performancePage.gotoReviews();
      count = await performancePage.openKpis();
    });
    await test.step('KPIs or the empty state are shown', async () => {
      expect(count).toMatch(/Records Found/);
    });
  });

  test('review search with unknown employee suggests nobody @regression', async ({ performancePage }) => {
    let suggestions: string[] = [];
    await test.step('look up an unknown employee', async () => {
      await performancePage.gotoReviews();
      suggestions = await performancePage.searchReviewsNoMatch(SearchBuilder.noMatchTerm());
    });
    await test.step('no employee is suggested', async () => {
      expect(suggestions.join(' ')).toContain('No Records Found');
    });
  });
});
