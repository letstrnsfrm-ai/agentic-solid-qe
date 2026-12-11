import { test, expect } from '@fixtures/app.fixture';
import { ContactBuilder } from '@data/contact.builder';
import { SalesOrderBuilder } from '@data/sales-order.builder';
import { ProductBuilder } from '@data/product.builder';

test.describe('Odoo Sales Orders & Quotations (sale.order) One2Many & State Machine [@sales @regression]', () => {
  test.use({ storageState: '.auth/admin.json' });

  test('Create Draft Quotation via UI with Many2One Customer and One2Many line @p0 @smoke', async ({ salesOrdersPage, odooAdminApi }) => {
    const corp = ContactBuilder.company();
    const partnerId = await odooAdminApi.create('res.partner', { name: corp.name, is_company: true });
    const createdIds: number[] = [];
    try {
      await test.step('Create quotation with 1 product line and verify web_save receipt + DB total', async () => {
        await salesOrdersPage.open(SalesOrderBuilder.route());
        const receipt = await salesOrdersPage.createQuotation(corp.name, [SalesOrderBuilder.singleLine()]);
        expect(receipt.ok).toBe(true);
        expect(receipt.protocolOk).toBe(true);

        const orders = await odooAdminApi.searchRead<{ id: number; state: string; amount_untaxed: number }>(
          'sale.order',
          [['partner_id', '=', partnerId]],
          ['id', 'state', 'amount_untaxed']
        );
        expect(orders.length).toBe(1);
        expect(orders[0].state).toBe('draft');
        expect(orders[0].amount_untaxed).toBe(2400);
        createdIds.push(orders[0].id);
      });
    } finally {
      await odooAdminApi.safeCleanup('sale.order', createdIds);
      await odooAdminApi.safeCleanup('res.partner', [partnerId]);
    }
  });

  test('Create multi-line One2Many Quotation and verify untaxed sum calculation @p0', async ({ salesOrdersPage, odooAdminApi }) => {
    const corp = ContactBuilder.company();
    const partnerId = await odooAdminApi.create('res.partner', { name: corp.name, is_company: true });
    const createdIds: number[] = [];
    try {
      await test.step('Add 2 One2Many lines (2*1200 + 4*250 = 3400) and verify total', async () => {
        await salesOrdersPage.open(SalesOrderBuilder.route());
        const receipt = await salesOrdersPage.createQuotation(corp.name, SalesOrderBuilder.multiLines());
        expect(receipt.ok).toBe(true);
        const orders = await odooAdminApi.searchRead<{ id: number; amount_untaxed: number }>(
          'sale.order',
          [['partner_id', '=', partnerId]],
          ['id', 'amount_untaxed']
        );
        expect(orders.length).toBe(1);
        expect(orders[0].amount_untaxed).toBe(3400);
        createdIds.push(orders[0].id);
      });
    } finally {
      await odooAdminApi.safeCleanup('sale.order', createdIds);
      await odooAdminApi.safeCleanup('res.partner', [partnerId]);
    }
  });

  test('Add an additional One2Many order line to existing Quotation and verify recalculation @p1', async ({ salesOrdersPage, odooAdminApi }) => {
    const corp = ContactBuilder.company();
    const partnerId = await odooAdminApi.create('res.partner', { name: corp.name, is_company: true });
    const prods = await odooAdminApi.searchRead<{ id: number }>('product.product', [['default_code', '=', 'QE-SAAS-001']], ['id']);
    const orderId = await odooAdminApi.create('sale.order', {
      partner_id: partnerId,
      order_line: [[0, 0, { product_id: prods[0].id, product_uom_qty: 1, price_unit: 1200 }]],
    });
    try {
      await test.step('Open quotation, add Support Plan line (2*500), and verify untaxed=2200', async () => {
        await salesOrdersPage.openRecord(orderId);
        const receipt = await salesOrdersPage.addProductLine(SalesOrderBuilder.singleLine(ProductBuilder.catalogDefaults().support, 2, 500));
        expect(receipt.ok).toBe(true);
        const rows = await odooAdminApi.searchRead<{ amount_untaxed: number }>('sale.order', [['id', '=', orderId]], ['amount_untaxed']);
        expect(rows[0].amount_untaxed).toBe(2200);
      });
    } finally {
      await odooAdminApi.safeCleanup('sale.order', [orderId]);
      await odooAdminApi.safeCleanup('res.partner', [partnerId]);
    }
  });

  test('Delete a One2Many order line from Quotation updates untaxed amount @p1', async ({ salesOrdersPage, odooAdminApi }) => {
    const corp = ContactBuilder.company();
    const partnerId = await odooAdminApi.create('res.partner', { name: corp.name, is_company: true });
    const prods = await odooAdminApi.searchRead<{ id: number }>('product.product', [['default_code', 'in', ['QE-SAAS-001', 'QE-SUPP-001']]], ['id']);
    const orderId = await odooAdminApi.create('sale.order', {
      partner_id: partnerId,
      order_line: [
        [0, 0, { product_id: prods[0].id, product_uom_qty: 1, price_unit: 1200 }],
        [0, 0, { product_id: prods[1].id, product_uom_qty: 1, price_unit: 500 }],
      ],
    });
    try {
      await test.step('Remove first order line and verify amount drops to 500', async () => {
        await salesOrdersPage.openRecord(orderId);
        const receipt = await salesOrdersPage.deleteFirstOrderLine();
        expect(receipt.ok).toBe(true);
        const rows = await odooAdminApi.searchRead<{ amount_untaxed: number }>('sale.order', [['id', '=', orderId]], ['amount_untaxed']);
        expect(rows[0].amount_untaxed).toBe(500);
      });
    } finally {
      await odooAdminApi.safeCleanup('sale.order', [orderId]);
      await odooAdminApi.safeCleanup('res.partner', [partnerId]);
    }
  });

  test('Confirm Quotation transitions state machine from Draft to Sales Order (sale) @p0 @smoke', async ({ salesOrdersPage, odooAdminApi }) => {
    const corp = ContactBuilder.company();
    const partnerId = await odooAdminApi.create('res.partner', { name: corp.name, is_company: true });
    const prods = await odooAdminApi.searchRead<{ id: number }>('product.product', [['default_code', '=', 'QE-SAAS-001']], ['id']);
    const orderId = await odooAdminApi.create('sale.order', {
      partner_id: partnerId,
      order_line: [[0, 0, { product_id: prods[0].id, product_uom_qty: 1, price_unit: 1200 }]],
    });
    try {
      await test.step('Confirm quotation and verify call_button receipt + state=sale', async () => {
        await salesOrdersPage.openRecord(orderId);
        const receipt = await salesOrdersPage.confirmOrder();
        expect(receipt.ok).toBe(true);
        await expect(salesOrdersPage.createInvoiceButton).toBeVisible();
        const rows = await odooAdminApi.searchRead<{ state: string }>('sale.order', [['id', '=', orderId]], ['state']);
        expect(rows[0].state).toBe('sale');
      });
    } finally {
      await odooAdminApi.safeCallKw('sale.order', 'action_cancel', [[orderId]]).catch(() => undefined);
      await odooAdminApi.safeCleanup('sale.order', [orderId]);
      await odooAdminApi.safeCleanup('res.partner', [partnerId]);
    }
  });

  test('Cancel Draft Quotation and Reset to Quotation restores Draft state @p0', async ({ salesOrdersPage, odooAdminApi }) => {
    const corp = ContactBuilder.company();
    const partnerId = await odooAdminApi.create('res.partner', { name: corp.name, is_company: true });
    const prods = await odooAdminApi.searchRead<{ id: number }>('product.product', [['default_code', '=', 'QE-SAAS-001']], ['id']);
    const orderId = await odooAdminApi.create('sale.order', {
      partner_id: partnerId,
      order_line: [[0, 0, { product_id: prods[0].id, product_uom_qty: 1, price_unit: 1200 }]],
    });
    try {
      await test.step('Cancel order, verify state=cancel, then Set to Quotation -> state=draft', async () => {
        await salesOrdersPage.openRecord(orderId);
        await salesOrdersPage.cancelOrder();
        await expect(salesOrdersPage.setToQuotationButton).toBeVisible();
        const cancelled = await odooAdminApi.searchRead<{ state: string }>('sale.order', [['id', '=', orderId]], ['state']);
        expect(cancelled[0].state).toBe('cancel');

        const resetReceipt = await salesOrdersPage.resetToQuotation();
        expect(resetReceipt.ok).toBe(true);
        const drafted = await odooAdminApi.searchRead<{ state: string }>('sale.order', [['id', '=', orderId]], ['state']);
        expect(drafted[0].state).toBe('draft');
      });
    } finally {
      await odooAdminApi.safeCleanup('sale.order', [orderId]);
      await odooAdminApi.safeCleanup('res.partner', [partnerId]);
    }
  });

  test('Duplicate Quotation via Action menu copies customer and order lines @p1', async ({ salesOrdersPage, odooAdminApi }) => {
    const corp = ContactBuilder.company();
    const partnerId = await odooAdminApi.create('res.partner', { name: corp.name, is_company: true });
    const prods = await odooAdminApi.searchRead<{ id: number }>('product.product', [['default_code', '=', 'QE-SAAS-001']], ['id']);
    const orderId = await odooAdminApi.create('sale.order', {
      partner_id: partnerId,
      order_line: [[0, 0, { product_id: prods[0].id, product_uom_qty: 2, price_unit: 1200 }]],
    });
    const extraIds: number[] = [];
    try {
      await test.step('Duplicate quotation and verify 2 orders exist with identical untaxed total', async () => {
        await salesOrdersPage.openRecord(orderId);
        const receipt = await salesOrdersPage.duplicateCurrent();
        expect(receipt.ok).toBe(true);
        const rows = await odooAdminApi.searchRead<{ id: number; amount_untaxed: number }>('sale.order', [['partner_id', '=', partnerId]], ['id', 'amount_untaxed']);
        expect(rows.length).toBe(2);
        expect(rows.every((r) => r.amount_untaxed === 2400)).toBe(true);
        for (const r of rows) {
          if (r.id !== orderId) extraIds.push(r.id);
        }
      });
    } finally {
      await odooAdminApi.safeCleanup('sale.order', [...extraIds, orderId]);
      await odooAdminApi.safeCleanup('res.partner', [partnerId]);
    }
  });

  test('Saving Quotation without a Customer is blocked by Odoo validation @p1', async ({ salesOrdersPage }) => {
    await test.step('Attempt to save quotation without customer and assert validation error', async () => {
      await salesOrdersPage.open(SalesOrderBuilder.route());
      await salesOrdersPage.attemptSaveEmpty();
      await expect(salesOrdersPage.validationFeedback).toBeVisible();
    });
  });

});
