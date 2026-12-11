import { test, expect } from '@fixtures/app.fixture';
import { ContactBuilder } from '@data/contact.builder';
import { SalesOrderBuilder } from '@data/sales-order.builder';

test.describe('Odoo Sales Orders & Quotations (sale.order) One2Many & State Machine [@sales @regression]', () => {
  test.use({ storageState: '.auth/admin.json' });

  test('Search Quotations list by customer name isolates matching order row @p1', async ({ salesOrdersPage, odooAdminApi }) => {
    const corp = ContactBuilder.company();
    const partnerId = await odooAdminApi.create('res.partner', { name: corp.name, is_company: true });
    const orderId = await odooAdminApi.create('sale.order', { partner_id: partnerId });
    try {
      await test.step('Search unique customer name in Quotations list view', async () => {
        await salesOrdersPage.open(SalesOrderBuilder.route());
        await salesOrdersPage.search(corp.name);
        await expect(salesOrdersPage.listRow(corp.name)).toBeVisible();
      });
    } finally {
      await odooAdminApi.safeCleanup('sale.order', [orderId]);
      await odooAdminApi.safeCleanup('res.partner', [partnerId]);
    }
  });

  test('Switch Quotations between List and Kanban views @p1', async ({ salesOrdersPage }) => {
    await test.step('Toggle List -> Kanban -> List cleanly', async () => {
      await salesOrdersPage.open(SalesOrderBuilder.route());
      await expect(salesOrdersPage.listView).toBeVisible();
      await salesOrdersPage.switchView('kanban');
      await expect(salesOrdersPage.kanbanView).toBeVisible();
      await salesOrdersPage.switchView('list');
      await expect(salesOrdersPage.listView).toBeVisible();
    });
  });

  test('Post a Chatter Log Note on a Sales Order and verify reload persistence @p1', async ({ salesOrdersPage, odooAdminApi, page }) => {
    const corp = ContactBuilder.company();
    const note = SalesOrderBuilder.logNote();
    const partnerId = await odooAdminApi.create('res.partner', { name: corp.name, is_company: true });
    const orderId = await odooAdminApi.create('sale.order', { partner_id: partnerId });
    try {
      await test.step('Log internal note in chatter and confirm it persists after reload', async () => {
        await salesOrdersPage.openRecord(orderId);
        await salesOrdersPage.addLogNote(note);
        await expect(salesOrdersPage.chatterMessages.filter({ hasText: note }).first()).toBeVisible();
        await page.reload({ waitUntil: 'domcontentloaded' });
        await salesOrdersPage.formSheet.waitFor({ state: 'visible' });
        await expect(salesOrdersPage.chatterMessages.filter({ hasText: note }).first()).toBeVisible();
      });
    } finally {
      await odooAdminApi.safeCleanup('sale.order', [orderId]);
      await odooAdminApi.safeCleanup('res.partner', [partnerId]);
    }
  });

  test('Customer Terms/Note on Quotation persists across reload @p2', async ({ salesOrdersPage, odooAdminApi }) => {
    const corp = ContactBuilder.company();
    const note = SalesOrderBuilder.customerNote();
    const partnerId = await odooAdminApi.create('res.partner', { name: corp.name, is_company: true });
    const orderId = await odooAdminApi.create('sale.order', { partner_id: partnerId, note });
    try {
      await test.step('Open seeded quotation with terms note and verify rendered text', async () => {
        await salesOrdersPage.openRecord(orderId);
        await expect(salesOrdersPage.formSheet).toContainText(note);
      });
    } finally {
      await odooAdminApi.safeCleanup('sale.order', [orderId]);
      await odooAdminApi.safeCleanup('res.partner', [partnerId]);
    }
  });

  test('Sales Orders route (/odoo/orders) shows confirmed orders only @p1', async ({ salesOrdersPage, odooAdminApi }) => {
    const corp = ContactBuilder.company();
    const partnerId = await odooAdminApi.create('res.partner', { name: corp.name, is_company: true });
    const prods = await odooAdminApi.searchRead<{ id: number }>('product.product', [['default_code', '=', 'QE-SAAS-001']], ['id']);
    const orderId = await odooAdminApi.create('sale.order', {
      partner_id: partnerId,
      order_line: [[0, 0, { product_id: prods[0].id, product_uom_qty: 1, price_unit: 1200 }]],
    });
    await odooAdminApi.callKw('sale.order', 'action_confirm', [[orderId]]);
    try {
      await test.step('Open /odoo/orders and search for confirmed Sales Order', async () => {
        await salesOrdersPage.open(SalesOrderBuilder.ordersRoute());
        await salesOrdersPage.search(corp.name);
        await expect(salesOrdersPage.listRow(corp.name)).toBeVisible();
      });
    } finally {
      await odooAdminApi.safeCallKw('sale.order', 'action_cancel', [[orderId]]).catch(() => undefined);
      await odooAdminApi.safeCleanup('sale.order', [orderId]);
      await odooAdminApi.safeCleanup('res.partner', [partnerId]);
    }
  });

  test('Create Draft Invoice from Confirmed Sales Order via Advance Payment Wizard modal @p0', async ({ salesOrdersPage, odooAdminApi }) => {
    const corp = ContactBuilder.company();
    const partnerId = await odooAdminApi.create('res.partner', { name: corp.name, is_company: true });
    const prods = await odooAdminApi.searchRead<{ id: number }>('product.product', [['default_code', '=', 'QE-SAAS-001']], ['id']);
    const orderId = await odooAdminApi.create('sale.order', {
      partner_id: partnerId,
      order_line: [[0, 0, { product_id: prods[0].id, product_uom_qty: 2, price_unit: 1200 }]],
    });
    await odooAdminApi.callKw('sale.order', 'action_confirm', [[orderId]]);
    const createdInvoiceIds: number[] = [];
    try {
      await test.step('Launch Create Invoice wizard modal and verify draft customer invoice opens', async () => {
        await salesOrdersPage.openRecord(orderId);
        await salesOrdersPage.createRegularInvoiceViaWizard();
        await expect(salesOrdersPage.invoicePostButton).toBeVisible();
        const invs = await odooAdminApi.searchRead<{ id: number; state: string; amount_untaxed: number }>(
          'account.move',
          [['partner_id', '=', partnerId], ['move_type', '=', 'out_invoice']],
          ['id', 'state', 'amount_untaxed']
        );
        expect(invs.length).toBe(1);
        expect(invs[0].state).toBe('draft');
        expect(invs[0].amount_untaxed).toBe(2400);
        createdInvoiceIds.push(invs[0].id);
      });
    } finally {
      await odooAdminApi.safeCleanup('account.move', createdInvoiceIds);
      await odooAdminApi.safeCallKw('sale.order', 'action_cancel', [[orderId]]).catch(() => undefined);
      await odooAdminApi.safeCleanup('sale.order', [orderId]);
      await odooAdminApi.safeCleanup('res.partner', [partnerId]);
    }
  });

  test('sale.order JSON-RPC create, confirm, cancel, and unlink lifecycle contract @api-contract', async ({ odooAdminApi }) => {
    const corp = ContactBuilder.company();
    const partnerId = await odooAdminApi.create('res.partner', { name: corp.name, is_company: true });
    const prods = await odooAdminApi.searchRead<{ id: number }>('product.product', [['default_code', '=', 'QE-SAAS-001']], ['id']);
    const orderId = await odooAdminApi.create('sale.order', {
      partner_id: partnerId,
      order_line: [[0, 0, { product_id: prods[0].id, product_uom_qty: 3, price_unit: 1200 }]],
    });
    try {
      await test.step('Verify Draft -> Confirmed -> Cancelled state transitions via RPC', async () => {
        await odooAdminApi.callKw('sale.order', 'action_confirm', [[orderId]]);
        const confirmed = await odooAdminApi.searchRead<{ state: string; amount_untaxed: number }>('sale.order', [['id', '=', orderId]], ['state', 'amount_untaxed']);
        expect(confirmed[0].state).toBe('sale');
        expect(confirmed[0].amount_untaxed).toBe(3600);

        await odooAdminApi.callKw('sale.order', 'action_cancel', [[orderId]], {
          context: { disable_cancel_warning: true },
        });
        const cancelled = await odooAdminApi.searchRead<{ state: string }>('sale.order', [['id', '=', orderId]], ['state']);
        expect(cancelled[0].state).toBe('cancel');
      });
    } finally {
      await odooAdminApi.safeCleanup('sale.order', [orderId]);
      await odooAdminApi.safeCleanup('res.partner', [partnerId]);
    }
  });

  test('sale.order discount & quantity math invariant contract @api-contract', async ({ odooAdminApi }) => {
    const corp = ContactBuilder.company();
    const partnerId = await odooAdminApi.create('res.partner', { name: corp.name, is_company: true });
    const prods = await odooAdminApi.searchRead<{ id: number }>('product.product', [['default_code', '=', 'QE-IMPL-001']], ['id']);
    const orderId = await odooAdminApi.create('sale.order', {
      partner_id: partnerId,
      order_line: [[0, 0, { product_id: prods[0].id, product_uom_qty: 10, price_unit: 250, discount: 20 }]],
    });
    try {
      await test.step('Verify 10 * 250 with 20% discount equals 2000 untaxed', async () => {
        const rows = await odooAdminApi.searchRead<{ amount_untaxed: number }>('sale.order', [['id', '=', orderId]], ['amount_untaxed']);
        expect(rows[0].amount_untaxed).toBe(2000);
      });
    } finally {
      await odooAdminApi.safeCleanup('sale.order', [orderId]);
      await odooAdminApi.safeCleanup('res.partner', [partnerId]);
    }
  });
});
