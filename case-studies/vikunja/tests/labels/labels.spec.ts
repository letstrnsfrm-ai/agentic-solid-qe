import { test, expect } from '@fixtures/app.fixture';
import { LabelBuilder } from '@data/label.builder';
import { UserBuilder } from '@data/user.builder';
import { captureMutationReceipt } from '@shared/api/mutation-receipt.helper';

test.describe('Vikunja Labels Management', () => {
  test('create new label via UI persists on /labels @p0 @smoke', async ({
    labelsPage,
    vikunjaApi,
    page,
  }) => {
    const user = UserBuilder.standardUser();
    const label = LabelBuilder.standard('UiCreate');
    let labelId: number | undefined;

    try {
      await test.step('Open /labels and create a new label', async () => {
        await labelsPage.open();
        await expect(labelsPage.panel.heading).toBeVisible();
        const receipt = await captureMutationReceipt<{ id?: number; title?: string }>(
          page,
          { urlPattern: '/api/v2/labels', method: 'POST' },
          () => labelsPage.panel.createLabel(label.title)
        );
        expect(receipt.status).toBe(201);
        expect(receipt.body?.title).toBe(label.title);
        labelId = receipt.body?.id;
      });

      await test.step('Verify created label appears in Manage Labels list', async () => {
        await labelsPage.open();
        await expect(labelsPage.panel.labelEntry(label.title)).toBeVisible();
      });
    } finally {
      if (labelId) {
        await vikunjaApi.login(user.username, user.password);
        await vikunjaApi.deleteLabel(labelId);
      }
    }
  });

  test('empty label title is rejected and keeps create modal open @p1 @regression', async ({
    labelsPage,
  }) => {
    const empty = LabelBuilder.emptyTitle();

    await test.step('Open New Label dialog and leave title empty', async () => {
      await labelsPage.open();
      await labelsPage.panel.newLabelLink.click();
      await labelsPage.panel.titleInput.fill(empty.title);
    });

    await test.step('Verify label creation dialog disables submission when empty', async () => {
      await expect(labelsPage.panel.createButton).toBeDisabled();
    });
  });

  test('seeded label renders in Manage Labels list @p1 @regression', async ({
    labelsPage,
    vikunjaApi,
  }) => {
    const user = UserBuilder.standardUser();
    const label = LabelBuilder.standard('Seeded');
    await vikunjaApi.login(user.username, user.password);
    const created = await vikunjaApi.createLabel(label.title, label.hexColor);
    expect(created.status).toBe(201);

    try {
      await test.step('Navigate to /labels and verify seeded label is listed', async () => {
        await labelsPage.open();
        await expect(labelsPage.panel.labelEntry(label.title)).toBeVisible();
      });
    } finally {
      await vikunjaApi.deleteLabel(created.body.id);
    }
  });

  test('labels API contract verifies create, list, and delete lifecycle @api-contract @p0', async ({
    vikunjaApi,
  }) => {
    const user = UserBuilder.standardUser();
    const label = LabelBuilder.standard('Api');
    await vikunjaApi.login(user.username, user.password);

    let createdId = 0;
    await test.step('Create label via API and verify 201 response', async () => {
      const res = await vikunjaApi.createLabel(label.title, label.hexColor);
      expect(res.status).toBe(201);
      expect(res.body.title).toBe(label.title);
      createdId = res.body.id;
    });

    await test.step('Verify label appears in GET /api/v2/labels and deletes cleanly', async () => {
      const list = await vikunjaApi.listLabels();
      expect(list.status).toBe(200);
      expect(list.body.items.some((i) => i.id === createdId)).toBe(true);

      const del = await vikunjaApi.deleteLabel(createdId);
      expect(del.status).toBe(204);
    });
  });

  test('colleague persona cannot see private label owned by standard user @p1 @regression', async ({
    vikunjaApi,
    request,
  }) => {
    const owner = UserBuilder.standardUser();
    const colleague = UserBuilder.adminUser();
    const label = LabelBuilder.standard('Private');
    await vikunjaApi.login(owner.username, owner.password);
    const created = await vikunjaApi.createLabel(label.title, label.hexColor);
    expect(created.status).toBe(201);

    try {
      await test.step('Verify colleague label list does not expose owner private label', async () => {
        const colleagueApi = new (vikunjaApi.constructor as new (r: typeof request) => typeof vikunjaApi)(request);
        await colleagueApi.login(colleague.username, colleague.password);
        const list = await colleagueApi.listLabels();
        expect(list.status).toBe(200);
        expect(list.body.items.some((i) => i.id === created.body.id)).toBe(false);
      });
    } finally {
      await vikunjaApi.deleteLabel(created.body.id);
    }
  });
});
