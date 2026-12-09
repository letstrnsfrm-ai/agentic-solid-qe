import { test, expect } from '@fixtures/app.fixture';
import { ProjectBuilder } from '@data/project.builder';
import { TaskBuilder } from '@data/task.builder';
import { UserBuilder } from '@data/user.builder';
import { captureMutationReceipt } from '@shared/api/mutation-receipt.helper';

test.describe('Vikunja Project Views (List, Kanban, Table, Gantt)', () => {
  test('switch across List, Gantt, Table, and Kanban tabs within a project @p0 @smoke', async ({
    viewsPage,
    vikunjaApi,
    page,
  }) => {
    const user = UserBuilder.standardUser();
    const project = ProjectBuilder.standard('Views');
    const task = TaskBuilder.standard('ViewItem');
    await vikunjaApi.login(user.username, user.password);
    const seededProj = await vikunjaApi.createProject(project.title);
    await vikunjaApi.createTask(seededProj.body.id, task.title);

    try {
      await test.step('Open project List view and verify task renders', async () => {
        await viewsPage.openProject(seededProj.body.id);
        await expect(viewsPage.quickAdd.taskLink(task.title)).toBeVisible();
      });

      await test.step('Switch to Table view and verify task row renders', async () => {
        await viewsPage.views.switchTo('table');
        await expect(viewsPage.views.tableElement).toContainText(task.title);
      });

      await test.step('Switch to Kanban view and verify board renders task card', async () => {
        await viewsPage.views.switchTo('kanban');
        await expect(viewsPage.views.root).toContainText(task.title);
      });

      await test.step('Switch to Gantt view and verify URL updates cleanly', async () => {
        await viewsPage.views.switchTo('gantt');
        await expect(page).toHaveURL(new RegExp(`/projects/${seededProj.body.id}/\\d+`));
      });
    } finally {
      await vikunjaApi.deleteProject(seededProj.body.id);
    }
  });

  test('Kanban view creates a new bucket and persists it @p0 @regression', async ({
    viewsPage,
    vikunjaApi,
    page,
  }) => {
    const user = UserBuilder.standardUser();
    const project = ProjectBuilder.standard('Kanban');
    const bucket = TaskBuilder.kanbanBucket('Review');
    await vikunjaApi.login(user.username, user.password);
    const seededProj = await vikunjaApi.createProject(project.title);

    try {
      await test.step('Open Kanban view for seeded project', async () => {
        await viewsPage.openProject(seededProj.body.id);
        await viewsPage.views.switchTo('kanban');
        await expect(viewsPage.views.addBucketButton).toBeVisible();
      });

      await test.step('Create a new Kanban bucket and capture HTTP 201 receipt', async () => {
        const receipt = await captureMutationReceipt<{ title?: string }>(
          page,
          { urlPattern: '/buckets', method: 'POST' },
          () => viewsPage.views.createKanbanBucket(bucket.title)
        );
        expect(receipt.status).toBe(201);
        expect(receipt.body?.title).toBe(bucket.title);
      });

      await test.step('Reload Kanban board and confirm bucket persists', async () => {
        await page.reload();
        await expect(viewsPage.views.root).toContainText(bucket.title);
      });
    } finally {
      await vikunjaApi.deleteProject(seededProj.body.id);
    }
  });

  test('Table view renders seeded tasks in tabular structure @p1 @regression', async ({
    viewsPage,
    vikunjaApi,
  }) => {
    const user = UserBuilder.standardUser();
    const project = ProjectBuilder.standard('Table');
    const t1 = TaskBuilder.standard('RowA');
    const t2 = TaskBuilder.standard('RowB');
    await vikunjaApi.login(user.username, user.password);
    const seededProj = await vikunjaApi.createProject(project.title);
    await vikunjaApi.createTask(seededProj.body.id, t1.title);
    await vikunjaApi.createTask(seededProj.body.id, t2.title);

    try {
      await test.step('Switch to Table view and verify both tasks appear in table', async () => {
        await viewsPage.openProject(seededProj.body.id);
        await viewsPage.views.switchTo('table');
        await expect(viewsPage.views.tableElement).toContainText(t1.title);
        await expect(viewsPage.views.tableElement).toContainText(t2.title);
      });
    } finally {
      await vikunjaApi.deleteProject(seededProj.body.id);
    }
  });

  test('List view displays Sort and Filters controls @p1 @regression', async ({
    viewsPage,
    vikunjaApi,
  }) => {
    const user = UserBuilder.standardUser();
    const project = ProjectBuilder.standard('Controls');
    await vikunjaApi.login(user.username, user.password);
    const seededProj = await vikunjaApi.createProject(project.title);

    try {
      await test.step('Open List view and verify Sort and Filters toolbar buttons', async () => {
        await viewsPage.openProject(seededProj.body.id);
        await expect(viewsPage.quickAdd.sortButton).toBeVisible();
        await expect(viewsPage.quickAdd.filtersButton).toBeVisible();
      });
    } finally {
      await vikunjaApi.deleteProject(seededProj.body.id);
    }
  });

  test('Gantt view loads without runtime errors on project with tasks @p2 @regression', async ({
    viewsPage,
    vikunjaApi,
  }) => {
    const user = UserBuilder.standardUser();
    const project = ProjectBuilder.standard('Gantt');
    const task = TaskBuilder.standard('Timeline');
    const startIso = new Date().toISOString();
    const endIso = new Date(Date.now() + 2 * 24 * 60 * 60 * 1000).toISOString();
    await vikunjaApi.login(user.username, user.password);
    const seededProj = await vikunjaApi.createProject(project.title);
    await vikunjaApi.createTask(seededProj.body.id, task.title, { start_date: startIso, end_date: endIso });

    try {
      await test.step('Open Gantt tab and verify dated task is present in timeline view', async () => {
        await viewsPage.openProject(seededProj.body.id);
        await viewsPage.views.switchTo('gantt');
        await expect(viewsPage.views.root).toContainText(task.title);
      });
    } finally {
      await vikunjaApi.deleteProject(seededProj.body.id);
    }
  });

  test('switching back from Kanban to List preserves project tasks @p1 @regression', async ({
    viewsPage,
    vikunjaApi,
  }) => {
    const user = UserBuilder.standardUser();
    const project = ProjectBuilder.standard('RoundTrip');
    const task = TaskBuilder.standard('Persist');
    await vikunjaApi.login(user.username, user.password);
    const seededProj = await vikunjaApi.createProject(project.title);
    await vikunjaApi.createTask(seededProj.body.id, task.title);

    try {
      await test.step('Navigate List -> Kanban -> List and verify task remains visible', async () => {
        await viewsPage.openProject(seededProj.body.id);
        await viewsPage.views.switchTo('kanban');
        await expect(viewsPage.views.root).toContainText(task.title);
        await viewsPage.views.switchTo('list');
        await expect(viewsPage.quickAdd.taskLink(task.title)).toBeVisible();
      });
    } finally {
      await vikunjaApi.deleteProject(seededProj.body.id);
    }
  });
});
