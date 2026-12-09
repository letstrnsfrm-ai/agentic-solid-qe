import { test, expect } from '@fixtures/app.fixture';
import { ProjectBuilder } from '@data/project.builder';
import { TaskBuilder } from '@data/task.builder';
import { UserBuilder } from '@data/user.builder';
import { captureMutationReceipt } from '@shared/api/mutation-receipt.helper';

test.describe('Vikunja Tasks & Subtasks Lifecycle', () => {
  test('quick-add task from Overview creates task and renders it @p0 @smoke', async ({
    tasksPage,
    vikunjaApi,
    page,
  }) => {
    const user = UserBuilder.standardUser();
    const task = TaskBuilder.standard('Overview');
    let createdTaskId: number | undefined;

    try {
      await test.step('Open Overview and add task via quick-add bar', async () => {
        await tasksPage.openOverview();
        const receipt = await captureMutationReceipt<{ id?: number; title?: string }>(
          page,
          { urlPattern: '/tasks', method: 'POST' },
          () => tasksPage.quickAdd.addTask(task.title)
        );
        expect(receipt.status).toBe(201);
        expect(receipt.ok).toBe(true);
        createdTaskId = receipt.body?.id;
      });

      await test.step('Verify newly created task appears in Current Tasks list', async () => {
        await expect(tasksPage.quickAdd.taskLink(task.title)).toBeVisible();
      });
    } finally {
      if (createdTaskId) {
        await vikunjaApi.login(user.username, user.password);
        await vikunjaApi.deleteTask(createdTaskId);
      }
    }
  });

  test('add task inside a project list persists across reload @p0 @smoke', async ({
    tasksPage,
    vikunjaApi,
    page,
  }) => {
    const user = UserBuilder.standardUser();
    const project = ProjectBuilder.standard('TaskProj');
    const task = TaskBuilder.standard('InProj');
    await vikunjaApi.login(user.username, user.password);
    const seededProj = await vikunjaApi.createProject(project.title);
    expect(seededProj.status).toBe(201);

    try {
      await test.step('Open seeded project and create task via UI', async () => {
        await tasksPage.openProjectView(seededProj.body.id);
        const receipt = await captureMutationReceipt<{ id?: number }>(
          page,
          { urlPattern: `/api/v2/projects/${seededProj.body.id}/tasks`, method: 'POST' },
          () => tasksPage.quickAdd.addTask(task.title)
        );
        expect(receipt.status).toBe(201);
        expect(receipt.ok).toBe(true);
      });

      await test.step('Reload project view and verify task persists', async () => {
        await page.reload();
        await expect(tasksPage.quickAdd.taskLink(task.title)).toBeVisible();
      });
    } finally {
      await vikunjaApi.deleteProject(seededProj.body.id);
    }
  });

  test('empty task title does not create a task in project @p1 @regression', async ({
    tasksPage,
    vikunjaApi,
  }) => {
    const user = UserBuilder.standardUser();
    const project = ProjectBuilder.standard('EmptyTask');
    const empty = TaskBuilder.emptyTitle();
    await vikunjaApi.login(user.username, user.password);
    const seededProj = await vikunjaApi.createProject(project.title);
    expect(seededProj.status).toBe(201);

    try {
      await test.step('Leave quick-add task input blank inside project', async () => {
        await tasksPage.openProjectView(seededProj.body.id);
        await tasksPage.quickAdd.taskInput.fill(empty.title);
      });

      await test.step('Verify quick-add submission is disabled when title is empty', async () => {
        await expect(tasksPage.quickAdd.taskInput).toHaveValue('');
        await expect(tasksPage.quickAdd.addButton).toBeDisabled();
      });
    } finally {
      await vikunjaApi.deleteProject(seededProj.body.id);
    }
  });

  test('open task detail page displays task title and Back to project navigation @p0 @regression', async ({
    tasksPage,
    vikunjaApi,
    page,
  }) => {
    const user = UserBuilder.standardUser();
    const project = ProjectBuilder.standard('DetailProj');
    const task = TaskBuilder.standard('Detail');
    await vikunjaApi.login(user.username, user.password);
    const seededProj = await vikunjaApi.createProject(project.title);
    const seededTask = await vikunjaApi.createTask(seededProj.body.id, task.title, { description: task.description });
    expect(seededTask.status).toBe(201);

    try {
      await test.step('Open task detail route and verify title & description render', async () => {
        await tasksPage.openTask(seededTask.body.id);
        await expect(tasksPage.detail.root).toContainText(task.title);
        await expect(tasksPage.detail.root).toContainText(task.description);
      });

      await test.step('Return to parent project from task detail', async () => {
        await tasksPage.detail.backToProjectButton.click();
        await expect(page).toHaveURL(new RegExp(`/projects/${seededProj.body.id}`));
      });
    } finally {
      await vikunjaApi.deleteProject(seededProj.body.id);
    }
  });

  test('mark task done from project list updates completion status @p0 @regression', async ({
    tasksPage,
    vikunjaApi,
    page,
  }) => {
    const user = UserBuilder.standardUser();
    const project = ProjectBuilder.standard('DoneProj');
    const task = TaskBuilder.standard('Complete');
    await vikunjaApi.login(user.username, user.password);
    const seededProj = await vikunjaApi.createProject(project.title);
    const seededTask = await vikunjaApi.createTask(seededProj.body.id, task.title);
    expect(seededTask.status).toBe(201);

    try {
      await test.step('Open task detail and mark task complete', async () => {
        await tasksPage.openTask(seededTask.body.id);
        const receipt = await captureMutationReceipt<{ done?: boolean }>(
          page,
          { urlPattern: `/api/v2/tasks/${seededTask.body.id}`, method: 'PATCH' },
          () => tasksPage.detail.toggleDone()
        );
        expect(receipt.status).toBe(200);
        expect(receipt.body?.done).toBe(true);
      });

      await test.step('Reload task detail and verify done state persists', async () => {
        await page.reload();
        await expect(tasksPage.detail.root).toContainText(/done/i);
      });
    } finally {
      await vikunjaApi.deleteProject(seededProj.body.id);
    }
  });

  test('delete task from task detail removes task from project @p1 @regression', async ({
    tasksPage,
    vikunjaApi,
    page,
  }) => {
    const user = UserBuilder.standardUser();
    const project = ProjectBuilder.standard('DelTaskProj');
    const task = TaskBuilder.standard('ToDelete');
    await vikunjaApi.login(user.username, user.password);
    const seededProj = await vikunjaApi.createProject(project.title);
    const seededTask = await vikunjaApi.createTask(seededProj.body.id, task.title);
    expect(seededTask.status).toBe(201);

    try {
      await test.step('Open task detail and delete task', async () => {
        await tasksPage.openTask(seededTask.body.id);
        const receipt = await captureMutationReceipt(
          page,
          { urlPattern: `/api/v2/tasks/${seededTask.body.id}`, method: 'DELETE' },
          () => tasksPage.detail.deleteTask()
        );
        expect(receipt.status).toBe(204);
      });

      await test.step('Verify deleted task is absent from project view', async () => {
        await tasksPage.openProjectView(seededProj.body.id);
        await expect(tasksPage.quickAdd.taskLink(task.title)).toHaveCount(0);
      });
    } finally {
      await vikunjaApi.deleteProject(seededProj.body.id);
    }
  });

  test('upcoming tasks route displays due task @p1 @regression', async ({
    tasksPage,
    vikunjaApi,
  }) => {
    const user = UserBuilder.standardUser();
    const project = ProjectBuilder.standard('UpcomingProj');
    const task = TaskBuilder.standard('DueTomorrow');
    const tomorrowIso = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
    await vikunjaApi.login(user.username, user.password);
    const seededProj = await vikunjaApi.createProject(project.title);
    const seededTask = await vikunjaApi.createTask(seededProj.body.id, task.title, { due_date: tomorrowIso });
    expect(seededTask.status).toBe(201);

    try {
      await test.step('Open Upcoming view and verify scheduled task is visible', async () => {
        await tasksPage.openUpcoming();
        await expect(tasksPage.quickAdd.root).toContainText(task.title);
      });
    } finally {
      await vikunjaApi.deleteProject(seededProj.body.id);
    }
  });

  test('tasks API contract creates and deletes tasks cleanly @api-contract @p0', async ({
    vikunjaApi,
  }) => {
    const user = UserBuilder.standardUser();
    const project = ProjectBuilder.standard('TaskApi');
    const task = TaskBuilder.standard('ApiItem');
    await vikunjaApi.login(user.username, user.password);
    const seededProj = await vikunjaApi.createProject(project.title);
    expect(seededProj.status).toBe(201);

    try {
      await test.step('Create task via API with priority and verify response contract', async () => {
        const created = await vikunjaApi.createTask(seededProj.body.id, task.title, { priority: 3 });
        expect(created.status).toBe(201);
        expect(created.body.title).toBe(task.title);
        expect(created.body.priority).toBe(3);

        const deleted = await vikunjaApi.deleteTask(created.body.id);
        expect(deleted.status).toBe(204);
      });
    } finally {
      await vikunjaApi.deleteProject(seededProj.body.id);
    }
  });

  test('quick search trigger opens search modal from header bar @p2 @regression', async ({
    tasksPage,
  }) => {
    await test.step('Open Overview and launch global quick search', async () => {
      await tasksPage.openOverview();
      await tasksPage.headerBar.openQuickSearch();
    });

    await test.step('Verify search dialog/input opens', async () => {
      await expect(tasksPage.headerBar.quickSearchInput).toBeVisible();
    });
  });
});
