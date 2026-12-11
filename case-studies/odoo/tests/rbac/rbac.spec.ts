import { test, expect } from '@fixtures/app.fixture';
import { ContactBuilder } from '@data/contact.builder';
import { CrmLeadBuilder } from '@data/crm-lead.builder';
import { SalesOrderBuilder } from '@data/sales-order.builder';

test.describe('Odoo Multi-Persona RBAC Boundaries (Admin vs Salesperson) [@rbac @security]', () => {
  // Default storageState is .auth/standard.json (Salesperson: Own Documents Only)

  test('Salesperson can access CRM Pipeline and create own opportunity @p0 @rbac', async ({ crmPipelinePage, odooAdminApi }) => {
    const lead = CrmLeadBuilder.opportunity();
    const createdIds: number[] = [];
    try {
      await test.step('Salesperson creates opportunity via CRM UI', async () => {
        await crmPipelinePage.open(CrmLeadBuilder.route());
        const receipt = await crmPipelinePage.quickCreateOpportunity(lead);
        expect(receipt.ok).toBe(true);
        await expect(crmPipelinePage.kanbanCard(lead.name)).toBeVisible();
        const rows = await odooAdminApi.searchRead<{ id: number }>('crm.lead', [['name', '=', lead.name]], ['id']);
        expect(rows.length).toBe(1);
        createdIds.push(rows[0].id);
      });
    } finally {
      await odooAdminApi.safeCleanup('crm.lead', createdIds);
    }
  });

  test('Salesperson can access Sales and create own Quotation @p0 @rbac', async ({ salesOrdersPage, odooAdminApi }) => {
    const corp = ContactBuilder.company();
    const partnerId = await odooAdminApi.create('res.partner', { name: corp.name, is_company: true });
    const createdOrderIds: number[] = [];
    try {
      await test.step('Salesperson creates a quotation for a customer', async () => {
        await salesOrdersPage.open(SalesOrderBuilder.route());
        const receipt = await salesOrdersPage.createQuotation(corp.name, [SalesOrderBuilder.singleLine()]);
        expect(receipt.ok).toBe(true);
        const orders = await odooAdminApi.searchRead<{ id: number; user_id: [number, string] }>(
          'sale.order',
          [['partner_id', '=', partnerId]],
          ['id', 'user_id']
        );
        expect(orders.length).toBe(1);
        createdOrderIds.push(orders[0].id);
      });
    } finally {
      await odooAdminApi.safeCleanup('sale.order', createdOrderIds);
      await odooAdminApi.safeCleanup('res.partner', [partnerId]);
    }
  });

  test('Salesperson can create a Contact in /odoo/contacts @p1 @rbac', async ({ contactsPage, odooAdminApi }) => {
    const contact = ContactBuilder.individual();
    const createdIds: number[] = [];
    try {
      await test.step('Salesperson creates contact and verifies persistence', async () => {
        await contactsPage.open(ContactBuilder.route());
        const receipt = await contactsPage.createContact(contact);
        expect(receipt.ok).toBe(true);
        const rows = await odooAdminApi.searchRead<{ id: number }>('res.partner', [['name', '=', contact.name]], ['id']);
        expect(rows.length).toBe(1);
        createdIds.push(rows[0].id);
      });
    } finally {
      await odooAdminApi.safeCleanup('res.partner', createdIds);
    }
  });

  test('Salesperson CANNOT read Admin-owned Quotation (Own Documents Only) @p0 @rbac @security', async ({ odooAdminApi, odooSalesApi }) => {
    const corp = ContactBuilder.company();
    const partnerId = await odooAdminApi.create('res.partner', { name: corp.name, is_company: true });
    const orderId = await odooAdminApi.create('sale.order', {
      partner_id: partnerId,
      user_id: odooAdminApi.currentUid,
    });
    try {
      await test.step('Verify Salesperson searchRead returns 0 rows for Admin-owned order', async () => {
        const visible = await odooSalesApi.searchRead('sale.order', [['id', '=', orderId]], ['id', 'name']);
        expect(visible.length).toBe(0);
      });
    } finally {
      await odooAdminApi.safeCleanup('sale.order', [orderId]);
      await odooAdminApi.safeCleanup('res.partner', [partnerId]);
    }
  });

  test('Salesperson CANNOT modify Admin-owned CRM Opportunity (JSON-RPC AccessError) @p0 @rbac @security', async ({ odooAdminApi, odooSalesApi }) => {
    const lead = CrmLeadBuilder.opportunity();
    const leadId = await odooAdminApi.create('crm.lead', {
      name: lead.name,
      type: 'opportunity',
      user_id: odooAdminApi.currentUid,
    });
    try {
      await test.step('Attempt Salesperson write on Admin lead and assert HTTP 200 protocolOk=false AccessError', async () => {
        const res = await odooSalesApi.safeCallKw('crm.lead', 'write', [[leadId], { expected_revenue: 999999 }]);
        expect(res.status).toBe(200);
        expect(res.protocolOk).toBe(false);
        expect(res.rpcErrorType).toMatch(/AccessError/i);
      });
    } finally {
      await odooAdminApi.safeCleanup('crm.lead', [leadId]);
    }
  });

  test('Salesperson CANNOT delete Admin-owned Sales Order (JSON-RPC AccessError) @p0 @rbac @security', async ({ odooAdminApi, odooSalesApi }) => {
    const corp = ContactBuilder.company();
    const partnerId = await odooAdminApi.create('res.partner', { name: corp.name, is_company: true });
    const orderId = await odooAdminApi.create('sale.order', {
      partner_id: partnerId,
      user_id: odooAdminApi.currentUid,
    });
    try {
      await test.step('Attempt Salesperson unlink on Admin order and verify AccessError', async () => {
        const res = await odooSalesApi.safeCallKw('sale.order', 'unlink', [[orderId]]);
        expect(res.status).toBe(200);
        expect(res.protocolOk).toBe(false);
        expect(res.rpcErrorType).toMatch(/AccessError/i);
      });
    } finally {
      await odooAdminApi.safeCleanup('sale.order', [orderId]);
      await odooAdminApi.safeCleanup('res.partner', [partnerId]);
    }
  });

  test('Salesperson CANNOT create or post Customer Invoices (Accounting restricted) @p0 @rbac @security', async ({ odooAdminApi, odooSalesApi }) => {
    const corp = ContactBuilder.company();
    const partnerId = await odooAdminApi.create('res.partner', { name: corp.name, is_company: true });
    try {
      await test.step('Attempt Salesperson account.move create and assert AccessError', async () => {
        const res = await odooSalesApi.safeCallKw('account.move', 'create', [
          { move_type: 'out_invoice', partner_id: partnerId },
        ]);
        expect(res.status).toBe(200);
        expect(res.protocolOk).toBe(false);
        expect(res.rpcErrorType).toMatch(/AccessError/i);
      });
    } finally {
      await odooAdminApi.safeCleanup('res.partner', [partnerId]);
    }
  });

  test('Salesperson CANNOT create system users in res.users (Settings restricted) @p0 @rbac @security', async ({ odooSalesApi }) => {
    await test.step('Attempt Salesperson res.users create and verify AccessError', async () => {
      const res = await odooSalesApi.safeCallKw('res.users', 'create', [
        { name: 'Unauthorized Escalation', login: 'escalate@odoo.local' },
      ]);
      expect(res.status).toBe(200);
      expect(res.protocolOk).toBe(false);
      expect(res.rpcErrorType).toMatch(/AccessError/i);
    });
  });

  test('Admin CAN view and confirm a Salesperson-owned Quotation @p0 @rbac', async ({ odooAdminApi, odooSalesApi }) => {
    const corp = ContactBuilder.company();
    const partnerId = await odooAdminApi.create('res.partner', { name: corp.name, is_company: true });
    const products = await odooAdminApi.searchRead<{ id: number }>('product.product', [['default_code', '=', 'QE-SAAS-001']], ['id']);
    const orderId = await odooSalesApi.create('sale.order', {
      partner_id: partnerId,
      order_line: [[0, 0, { product_id: products[0].id, product_uom_qty: 1, price_unit: 1200 }]],
    });
    try {
      await test.step('Admin confirms Salesperson quotation via RPC and verifies state=sale', async () => {
        await odooAdminApi.callKw('sale.order', 'action_confirm', [[orderId]]);
        const rows = await odooAdminApi.searchRead<{ state: string }>('sale.order', [['id', '=', orderId]], ['state']);
        expect(rows[0].state).toBe('sale');
      });
    } finally {
      await odooAdminApi.safeCallKw('sale.order', 'action_cancel', [[orderId]]).catch(() => undefined);
      await odooAdminApi.safeCleanup('sale.order', [orderId]);
      await odooAdminApi.safeCleanup('res.partner', [partnerId]);
    }
  });

  test('Admin CAN create and post an invoice for a Salesperson-owned customer @p1 @rbac', async ({ odooAdminApi, odooSalesApi }) => {
    const corp = ContactBuilder.company();
    const partnerId = await odooSalesApi.create('res.partner', { name: corp.name, is_company: true });
    const products = await odooAdminApi.searchRead<{ id: number }>('product.product', [['default_code', '=', 'QE-SAAS-001']], ['id']);
    const moveId = await odooAdminApi.create('account.move', {
      move_type: 'out_invoice',
      partner_id: partnerId,
      invoice_line_ids: [[0, 0, { product_id: products[0].id, quantity: 1, price_unit: 1200 }]],
    });
    try {
      await test.step('Admin posts invoice and verifies state=posted', async () => {
        await odooAdminApi.callKw('account.move', 'action_post', [[moveId]]);
        const rows = await odooAdminApi.searchRead<{ state: string; amount_total: number }>('account.move', [['id', '=', moveId]], ['state', 'amount_total']);
        expect(rows[0].state).toBe('posted');
        expect(rows[0].amount_total).toBeGreaterThanOrEqual(1200);
      });
    } finally {
      await odooAdminApi.safeCallKw('account.move', 'button_draft', [[moveId]]).catch(() => undefined);
      await odooAdminApi.safeCallKw('account.move', 'button_cancel', [[moveId]]).catch(() => undefined);
      await odooAdminApi.safeCleanup('account.move', [moveId]);
      await odooAdminApi.safeCleanup('res.partner', [partnerId]);
    }
  });
});
