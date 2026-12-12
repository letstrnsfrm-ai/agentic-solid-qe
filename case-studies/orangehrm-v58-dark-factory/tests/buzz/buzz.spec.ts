import { test, expect } from '@fixtures/pages.fixture';
import { SearchBuilder } from '@data/search.builder';

test.describe('Buzz', () => {
  test('buzz feed renders with composer and sort options @p0 @oracle:buzz-feed-renders', async ({ buzzPage }) => {
    await test.step('open the buzz feed', async () => {
      await buzzPage.goto();
    });
    await test.step('the feed reaches a definitive state', async () => {
      expect(await buzzPage.headingText()).toContain('Buzz Newsfeed');
      const state = await buzzPage.feedState();
      expect(['posts', 'empty']).toContain(state);
    });
    await test.step('known defect: posting stays available with an empty composer', async () => {
      // Defect: defects/DEFECT-buzz-post-button-enabled-empty-composer.md (P3)
      // Asserting current behaviour so a fix surfaces as a failure to re-triage.
      expect(await buzzPage.composerValue()).toBe('');
      await expect(buzzPage.postButton).toBeEnabled();
    });
  });

  test('sort options list the three orderings @smoke', async ({ buzzPage }) => {
    await test.step('open the buzz feed', async () => {
      await buzzPage.goto();
    });
    await test.step('all three orderings are offered', async () => {
      const options = await buzzPage.sortOptions();
      expect(options).toEqual(
        expect.arrayContaining(['Most Recent Posts', 'Most Liked Posts', 'Most Commented Posts']),
      );
    });
  });

  test('most liked ordering can be selected @smoke', async ({ buzzPage }) => {
    await test.step('switch the feed ordering', async () => {
      await buzzPage.goto();
      await buzzPage.activateSort('Most Liked Posts');
    });
    await test.step('the feed remains in a definitive state', async () => {
      const state = await buzzPage.feedState();
      expect(['posts', 'empty']).toContain(state);
    });
  });

  test('composer draft can be discarded without posting @regression', async ({ buzzPage }) => {
    await test.step('draft a post, then discard it', async () => {
      await buzzPage.goto();
      await buzzPage.typeInComposer(SearchBuilder.noMatchTerm());
      expect((await buzzPage.composerValue()).length).toBeGreaterThan(0);
      await buzzPage.discardComposer();
    });
    await test.step('the composer is empty again', async () => {
      expect(await buzzPage.composerValue()).toBe('');
    });
  });

  test('upcoming anniversaries section renders @regression', async ({ buzzPage }) => {
    await test.step('open the buzz feed', async () => {
      await buzzPage.goto();
    });
    await test.step('the anniversaries section is shown', async () => {
      expect(await buzzPage.anniversariesVisible()).toBe(true);
    });
  });
});
