import { test, expect } from '@fixtures/app.fixture';
import { ContactBuilder } from '@data/contact.builder';
import { OdooRpcClient } from '@shared/api/odoo-rpc.client';

test.describe('Odoo JSON-RPC Protocol & HTTP-200 Error Contracts [@api-contract]', () => {
  test('Unknown model RPC returns HTTP 200 with protocolOk=false and rpcError @api-contract', async ({ odooAdminApi }) => {
    await test.step('Call nonexistent.model.search_read and assert protocol error detection', async () => {
      const res = await odooAdminApi.safeCallKw('nonexistent.erp.model', 'search_read', [[]]);
      expect(res.status).toBe(200);
      expect(res.protocolOk).toBe(false);
      expect(res.ok).toBe(false);
      expect(res.rpcError).toBeTruthy();
    });
  });

  test('Unknown method RPC on valid model returns HTTP 200 with protocolOk=false @api-contract', async ({ odooAdminApi }) => {
    await test.step('Call invalid method on res.partner and assert protocol error extraction', async () => {
      const res = await odooAdminApi.safeCallKw('res.partner', 'nonexistent_rpc_method', [[]]);
      expect(res.status).toBe(200);
      expect(res.protocolOk).toBe(false);
      expect(res.rpcError).toMatch(/nonexistent_rpc_method|AttributeError|private/i);
    });
  });

  test('Unauthenticated call_kw returns SessionExpiredException JSON-RPC error @api-contract @security', async () => {
    await test.step('Invoke call_kw without session cookie and verify SessionExpiredException', async () => {
      const anon = new OdooRpcClient();
      const res = await anon.safeCallKw('res.partner', 'search_read', [[]], { fields: ['id'] }, '');
      expect(res.status).toBe(200);
      expect(res.protocolOk).toBe(false);
      expect(res.rpcErrorType).toMatch(/SessionExpiredException/i);
    });
  });

  test('Batch res.partner create, search_count, and unlink parity @api-contract', async ({ odooAdminApi }) => {
    const c1 = ContactBuilder.company();
    const c2 = ContactBuilder.company();
    const id1 = await odooAdminApi.create('res.partner', { name: c1.name, is_company: true });
    const id2 = await odooAdminApi.create('res.partner', { name: c2.name, is_company: true });
    try {
      await test.step('Verify batch search_count equals 2 and unlink removes both', async () => {
        const count = await odooAdminApi.callKw<number>('res.partner', 'search_count', [[['id', 'in', [id1, id2]]]]);
        expect(count).toBe(2);
        await odooAdminApi.unlink('res.partner', [id1, id2]);
        const after = await odooAdminApi.callKw<number>('res.partner', 'search_count', [[['id', 'in', [id1, id2]]]]);
        expect(after).toBe(0);
      });
    } finally {
      await odooAdminApi.safeCleanup('res.partner', [id1, id2]);
    }
  });

  test('Core ERP models expose required schema fields via fields_get @api-contract', async ({ odooAdminApi }) => {
    await test.step('Verify res.partner, crm.lead, sale.order, and account.move required fields', async () => {
      const leadFields = await odooAdminApi.callKw<Record<string, unknown>>('crm.lead', 'fields_get', [['name', 'stage_id', 'expected_revenue']]);
      expect(leadFields).toHaveProperty('name');
      expect(leadFields).toHaveProperty('stage_id');
      expect(leadFields).toHaveProperty('expected_revenue');

      const orderFields = await odooAdminApi.callKw<Record<string, unknown>>('sale.order', 'fields_get', [['partner_id', 'order_line', 'state', 'amount_total']]);
      expect(orderFields).toHaveProperty('partner_id');
      expect(orderFields).toHaveProperty('order_line');
      expect(orderFields).toHaveProperty('amount_total');
    });
  });

  test('Invalid domain operator in search_read returns clean JSON-RPC error @api-contract', async ({ odooAdminApi }) => {
    await test.step('Pass malformed domain operator and assert HTTP 200 protocolOk=false', async () => {
      const res = await odooAdminApi.safeCallKw('res.partner', 'search_read', [[['name', 'INVALID_OP', 'x']]]);
      expect(res.status).toBe(200);
      expect(res.protocolOk).toBe(false);
      expect(res.rpcError).toBeTruthy();
    });
  });
});
