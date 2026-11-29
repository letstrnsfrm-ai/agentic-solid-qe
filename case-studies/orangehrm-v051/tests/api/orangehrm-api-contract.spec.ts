import { test, expect } from '@fixtures/app.fixture';
import { OrangeHrmDataBuilder } from '@data/orangehrm.builder';

test.use({ storageState: '.auth/standard.json' });

test.describe('OrangeHRM REST API v2 Contracts [@api-contract @smoke]', () => {
  test('GET /api/v2/dashboard/shortcuts returns 200 with expected shortcut flags @api-contract @smoke', async ({
    orangeHrmApi,
  }) => {
    const data = OrangeHrmDataBuilder.apiContracts();
    const res = await test.step('Fetch dashboard shortcuts from API v2', async () => {
      return orangeHrmApi.getDashboardShortcuts();
    });
    await test.step('Verify 200 response and boolean shortcut contract keys', async () => {
      expect(res.status).toBe(data.okStatus);
      expect(res.ok).toBe(true);
      for (const key of data.shortcutsKeys) {
        expect(typeof res.body?.data?.[key]).toBe('boolean');
      }
    });
  });

  test('PIM employees API lists records and EmployeeSeeder creates isolated employee @api-contract @p0', async ({
    orangeHrmApi,
    employeeSeeder,
  }) => {
    const data = OrangeHrmDataBuilder.apiContracts();
    const listRes = await test.step('List PIM employees via API v2', async () => {
      return orangeHrmApi.listEmployees(5);
    });
    await test.step('Verify 200 response and employee record schema', async () => {
      expect(listRes.status).toBe(data.okStatus);
      expect(Array.isArray(listRes.body?.data)).toBe(true);
      expect(listRes.body.data.length).toBeGreaterThan(0);
    });
    const seeded = await test.step('Seed isolated employee via EmployeeSeeder', async () => {
      return employeeSeeder.seed();
    });
    await test.step('Verify seeded employee handle has valid empNumber and employeeId', async () => {
      expect(seeded.empNumber).toBeGreaterThan(0);
      expect(seeded.employeeId.length).toBeGreaterThan(0);
    });
  });
});
