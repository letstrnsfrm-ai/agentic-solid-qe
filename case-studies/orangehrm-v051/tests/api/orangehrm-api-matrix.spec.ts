import { test, expect } from '@fixtures/app.fixture';
import { Wave4DataBuilder } from '@data/wave4.builder';

test.use({ storageState: '.auth/standard.json' });

test.describe('OrangeHRM REST API v2 Matrix [@api-contract @regression]', () => {
  test('GET /api/v2/admin/users returns Admin user in list @api-contract @regression', async ({ orangeHrmApi }) => {
    const data = Wave4DataBuilder.apiMatrix();
    const res = await test.step('Fetch system users via API v2', async () => {
      return orangeHrmApi.listUsers(20);
    });
    await test.step('Verify 200 status and Admin user presence', async () => {
      expect(res.status).toBe(data.okStatus);
      expect(Array.isArray(res.body?.data)).toBe(true);
      expect(res.body.data.some((u) => u.userName === data.adminUsername)).toBe(true);
    });
  });

  test('GET /api/v2/admin/job-titles returns valid job title records @api-contract @regression', async ({
    orangeHrmApi,
  }) => {
    const data = Wave4DataBuilder.apiMatrix();
    const res = await test.step('Fetch job titles via API v2', async () => {
      return orangeHrmApi.listJobTitles(10);
    });
    await test.step('Verify 200 status and array payload', async () => {
      expect(res.status).toBe(data.okStatus);
      expect(Array.isArray(res.body?.data)).toBe(true);
    });
  });

  test('GET /api/v2/admin/employment-statuses returns valid status records @api-contract @regression', async ({
    orangeHrmApi,
  }) => {
    const data = Wave4DataBuilder.apiMatrix();
    const res = await test.step('Fetch employment statuses via API v2', async () => {
      return orangeHrmApi.listEmploymentStatuses();
    });
    await test.step('Verify 200 status and array payload', async () => {
      expect(res.status).toBe(data.okStatus);
      expect(Array.isArray(res.body?.data)).toBe(true);
    });
  });

  test('GET /api/v2/leave/leave-types returns configured leave types @api-contract @regression', async ({
    orangeHrmApi,
  }) => {
    const data = Wave4DataBuilder.apiMatrix();
    const res = await test.step('Fetch leave types via API v2', async () => {
      return orangeHrmApi.listLeaveTypes();
    });
    await test.step('Verify 200 status and array payload', async () => {
      expect(res.status).toBe(data.okStatus);
      expect(Array.isArray(res.body?.data)).toBe(true);
    });
  });

  test('GET /api/v2/recruitment/vacancies returns vacancy list @api-contract @regression', async ({ orangeHrmApi }) => {
    const data = Wave4DataBuilder.apiMatrix();
    const res = await test.step('Fetch recruitment vacancies via API v2', async () => {
      return orangeHrmApi.listVacancies(10);
    });
    await test.step('Verify 200 status and array payload', async () => {
      expect(res.status).toBe(data.okStatus);
      expect(Array.isArray(res.body?.data)).toBe(true);
    });
  });

  test('GET /api/v2/buzz/feed returns newsfeed list @api-contract @regression', async ({ orangeHrmApi }) => {
    const data = Wave4DataBuilder.apiMatrix();
    const res = await test.step('Fetch Buzz feed via API v2', async () => {
      return orangeHrmApi.getBuzzFeed(5);
    });
    await test.step('Verify 200 status and array payload', async () => {
      expect(res.status).toBe(data.okStatus);
      expect(Array.isArray(res.body?.data)).toBe(true);
    });
  });
});
