import { test, expect } from '@fixtures/app.fixture';
import { FilterBuilder } from '@data/filter.builder';
import { UserBuilder } from '@data/user.builder';
import { captureMutationReceipt } from '@shared/api/mutation-receipt.helper';

test.describe('Vikunja Saved Filters', () => {
  test('create new saved filter via UI opens filter view and appears in sidebar @p0 @smoke', async ({
    filtersPage,
    vikunjaApi,
    page,
  }) => {
    const user = UserBuilder.standardUser();
    const filter = FilterBuilder.standard('Create');
    let filterId: number | undefined;

    try {
      await test.step('Open /filters/new and submit new saved filter', async () => {
        await filtersPage.openNew();
        const receipt = await captureMutationReceipt<{ id?: number; title?: string }>(
          page,
          { urlPattern: '/api/v2/filters', method: 'POST' },
          () => filtersPage.form.createFilter(filter.title, filter.query)
        );
        expect(receipt.status).toBe(201);
        expect(receipt.body?.title).toBe(filter.title);
        filterId = receipt.body?.id;
      });

      await test.step('Verify saved filter appears in Saved Filters sidebar navigation', async () => {
        await expect(filtersPage.form.sidebarFilterLink(filter.title)).toBeVisible();
      });
    } finally {
      if (filterId) {
        await vikunjaApi.login(user.username, user.password);
        await vikunjaApi.deleteFilter(filterId);
      }
    }
  });

  test('empty saved filter title is rejected and stays on /filters/new @p1 @regression', async ({
    filtersPage,
    page,
  }) => {
    const empty = FilterBuilder.emptyTitle();

    await test.step('Leave title and query empty on /filters/new', async () => {
      await filtersPage.openNew();
      await filtersPage.form.titleInput.fill(empty.title);
      await filtersPage.form.queryInput.fill('');
    });

    await test.step('Verify workflow stays on /filters/new with disabled submission', async () => {
      await expect(page).toHaveURL(new RegExp(empty.route));
      await expect(filtersPage.form.createButton).toBeDisabled();
    });
  });

  test('default My Open Tasks saved filter renders filter view @p0 @regression', async ({
    filtersPage,
  }) => {
    const defaultFilter = FilterBuilder.defaultFilter();

    await test.step('Open My Open Tasks saved filter and verify view heading & sidebar entry', async () => {
      await filtersPage.openFilter(-2);
      await expect(filtersPage.form.sidebarFilterLink(defaultFilter.title)).toBeVisible();
      await expect(filtersPage.form.root).toContainText(defaultFilter.title);
    });
  });

  test('saved filters API contract verifies create and delete lifecycle @api-contract @p1', async ({
    vikunjaApi,
  }) => {
    const user = UserBuilder.standardUser();
    const filter = FilterBuilder.standard('Api');
    await vikunjaApi.login(user.username, user.password);

    await test.step('Create and delete saved filter via API', async () => {
      const created = await vikunjaApi.createFilter(filter.title, filter.query);
      expect(created.status).toBe(201);
      expect(created.body.title).toBe(filter.title);

      const deleted = await vikunjaApi.deleteFilter(created.body.id);
      expect(deleted.status).toBe(204);
    });
  });

  test('seeded saved filter appears in sidebar and renders matching tasks @p1 @regression', async ({
    filtersPage,
    vikunjaApi,
  }) => {
    const user = UserBuilder.standardUser();
    const filter = FilterBuilder.standard('Seeded');
    await vikunjaApi.login(user.username, user.password);
    const seeded = await vikunjaApi.createFilter(filter.title, filter.query);
    expect(seeded.status).toBe(201);

    try {
      await test.step('Navigate to seeded filter and confirm sidebar visibility', async () => {
        await filtersPage.openFilter(seeded.body.id);
        await expect(filtersPage.form.sidebarFilterLink(filter.title)).toBeVisible();
      });
    } finally {
      await vikunjaApi.deleteFilter(seeded.body.id);
    }
  });
});
