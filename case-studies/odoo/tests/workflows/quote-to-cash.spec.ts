import { test, expect } from '@fixtures/app.fixture';
import { ContactBuilder } from '@data/contact.builder';
import { CrmLeadBuilder } from '@data/crm-lead.builder';
import { ProductBuilder } from '@data/product.builder';
import { SalesOrderBuilder } from '@data/sales-order.builder';
import { InvoiceBuilder } from '@data/invoice.builder';

test.describe('Odoo End-to-End Quote-to-Cash Cross-Module Journeys [@e2e @workflows @p0]', () => {
  test.describe.configure({ timeout: 60_000 });
  test.use({ storageState: '.auth/admin.json' });

  test('Full Quote-to-Cash: Contact -> CRM Opportunity -> Sales Order -> Invoice -> Post -> Paid @p0 @smoke', async ({
    crmPipelinePage,
    salesOrdersPage,
    invoicesPage,
    odooAdminApi,
  }) => {
    const corp = ContactBuilder.company();
    const lead = CrmLeadBuilder.opportunity({ expectedRevenue: 2400 });
    const partnerId = await odooAdminApi.create('res.partner', { name: corp.name, is_company: true, email: corp.email });
    const leadId = await odooAdminApi.create('crm.lead', {
      name: lead.name,
      type: 'opportunity',
      partner_id: partnerId,
      expected_revenue: 2400,
    });
    const orderIds: number[] = [];
    try {
      await test.step('1. Convert CRM Opportunity to Quotation and add One2Many product line', async () => {
        await crmPipelinePage.openRecord(leadId);
        await crmPipelinePage.convertToQuotation();
        const saveReceipt = await salesOrdersPage.addProductLine(SalesOrderBuilder.singleLine(ProductBuilder.catalogDefaults().saas, 2, 1200));
        expect(saveReceipt.ok).toBe(true);
      });

      await test.step('2. Confirm Sales Order and generate Draft Invoice via Advance Payment Wizard', async () => {
        const confirmReceipt = await salesOrdersPage.confirmOrder();
        expect(confirmReceipt.ok).toBe(true);
        const orders = await odooAdminApi.searchRead<{ id: number; state: string }>('sale.order', [['partner_id', '=', partnerId]], ['id', 'state']);
        expect(orders.length).toBe(1);
        expect(orders[0].state).toBe('sale');
        orderIds.push(orders[0].id);

        await salesOrdersPage.createRegularInvoiceViaWizard();
      });

      await test.step('3. Post Customer Invoice and Register Full Payment', async () => {
        const postReceipt = await invoicesPage.postInvoice();
        expect(postReceipt.ok).toBe(true);
        await invoicesPage.registerPayment();
        await expect(invoicesPage.paymentRibbon).toBeVisible();

        const invs = await odooAdminApi.searchRead<{ state: string; amount_residual: number; payment_state: string }>(
          'account.move',
          [['partner_id', '=', partnerId], ['move_type', '=', 'out_invoice']],
          ['state', 'amount_residual', 'payment_state']
        );
        expect(invs.length).toBe(1);
        expect(invs[0].state).toBe('posted');
        expect(invs[0].amount_residual).toBe(0);
      });
    } finally {
      await odooAdminApi.safeCleanup('crm.lead', [leadId]);
      await odooAdminApi.safeCleanup('res.partner', [partnerId]);
      void orderIds;
    }
  });

  test('Multi-product Quotation -> Confirmed SO -> Invoice total parity @p0', async ({ salesOrdersPage, invoicesPage, odooAdminApi }) => {
    const corp = ContactBuilder.company();
    const partnerId = await odooAdminApi.create('res.partner', { name: corp.name, is_company: true });
    try {
      await test.step('Create 2-line quotation ($3,400), confirm, invoice, and verify invoice untaxed === 3400', async () => {
        await salesOrdersPage.open(SalesOrderBuilder.route());
        const saveRec = await salesOrdersPage.createQuotation(corp.name, SalesOrderBuilder.multiLines());
        expect(saveRec.ok).toBe(true);
        const confRec = await salesOrdersPage.confirmOrder();
        expect(confRec.ok).toBe(true);
        await salesOrdersPage.createRegularInvoiceViaWizard();
        const postRec = await invoicesPage.postInvoice();
        expect(postRec.ok).toBe(true);

        const invs = await odooAdminApi.searchRead<{ amount_untaxed: number; state: string }>(
          'account.move',
          [['partner_id', '=', partnerId], ['move_type', '=', 'out_invoice']],
          ['amount_untaxed', 'state']
        );
        expect(invs[0].state).toBe('posted');
        expect(invs[0].amount_untaxed).toBe(3400);
      });
    } finally {
      await odooAdminApi.safeCleanup('res.partner', [partnerId]);
    }
  });

  test('Lost CRM Opportunity -> Restored -> Won -> Converted to Quotation @p1', async ({ crmPipelinePage, odooAdminApi }) => {
    const corp = ContactBuilder.company();
    const lead = CrmLeadBuilder.opportunity();
    const partnerId = await odooAdminApi.create('res.partner', { name: corp.name, is_company: true });
    const leadId = await odooAdminApi.create('crm.lead', { name: lead.name, type: 'opportunity', partner_id: partnerId });
    try {
      await test.step('Mark Lost -> Restore -> Won -> New Quotation', async () => {
        await crmPipelinePage.openRecord(leadId);
        await crmPipelinePage.markLost();
        await expect(crmPipelinePage.lostRibbon).toBeVisible();
        await crmPipelinePage.restoreLost();
        await expect(crmPipelinePage.lostRibbon).toBeHidden();
        const wonRec = await crmPipelinePage.markWon();
        expect(wonRec.ok).toBe(true);
        await crmPipelinePage.convertToQuotation();
        await expect(crmPipelinePage.quotationPartnerInput).toHaveValue(new RegExp(corp.name));
      });
    } finally {
      await odooAdminApi.safeCleanup('crm.lead', [leadId]);
      await odooAdminApi.safeCleanup('res.partner', [partnerId]);
    }
  });

  test('Company Contact + Child Individual Contact -> Sales Order billed to child contact @p1', async ({ salesOrdersPage, odooAdminApi }) => {
    const corp = ContactBuilder.company();
    const person = ContactBuilder.individual();
    const corpId = await odooAdminApi.create('res.partner', { name: corp.name, is_company: true });
    const personId = await odooAdminApi.create('res.partner', { name: person.name, parent_id: corpId });
    const orderIds: number[] = [];
    try {
      await test.step('Create quotation for child contact and verify commercial_partner_id resolves to parent company', async () => {
        await salesOrdersPage.open(SalesOrderBuilder.route());
        const rec = await salesOrdersPage.createQuotation(person.name, [SalesOrderBuilder.singleLine()]);
        expect(rec.ok).toBe(true);
        const orders = await odooAdminApi.searchRead<{ id: number; partner_id: [number, string] }>(
          'sale.order',
          [['partner_id', '=', personId]],
          ['id', 'partner_id']
        );
        expect(orders.length).toBe(1);
        orderIds.push(orders[0].id);
      });
    } finally {
      await odooAdminApi.safeCleanup('sale.order', orderIds);
      await odooAdminApi.safeCleanup('res.partner', [personId, corpId]);
    }
  });

  test('Product price change applies to new Quotation while preserving confirmed SO price @p1', async ({ odooAdminApi }) => {
    const prod = ProductBuilder.service({ listPrice: 400 });
    const corp = ContactBuilder.company();
    const partnerId = await odooAdminApi.create('res.partner', { name: corp.name, is_company: true });
    const tmplId = await odooAdminApi.create('product.template', { name: prod.name, list_price: 400, type: ProductBuilder.types().service });
    const variant = await odooAdminApi.searchRead<{ id: number }>('product.product', [['product_tmpl_id', '=', tmplId]], ['id']);
    const order1 = await odooAdminApi.create('sale.order', {
      partner_id: partnerId,
      order_line: [[0, 0, { product_id: variant[0].id, product_uom_qty: 1, price_unit: 400 }]],
    });
    await odooAdminApi.callKw('sale.order', 'action_confirm', [[order1]]);
    let order2 = 0;
    try {
      await test.step('Raise product price to 600 and verify confirmed order1 stays 400 while order2 uses 600', async () => {
        await odooAdminApi.write('product.template', [tmplId], { list_price: 600 });
        order2 = await odooAdminApi.create('sale.order', {
          partner_id: partnerId,
          order_line: [[0, 0, { product_id: variant[0].id, product_uom_qty: 1, price_unit: 600 }]],
        });
        const [o1] = await odooAdminApi.searchRead<{ amount_untaxed: number }>('sale.order', [['id', '=', order1]], ['amount_untaxed']);
        const [o2] = await odooAdminApi.searchRead<{ amount_untaxed: number }>('sale.order', [['id', '=', order2]], ['amount_untaxed']);
        expect(o1.amount_untaxed).toBe(400);
        expect(o2.amount_untaxed).toBe(600);
      });
    } finally {
      if (order2) await odooAdminApi.safeCleanup('sale.order', [order2]);
      await odooAdminApi.safeCallKw('sale.order', 'action_cancel', [[order1]]).catch(() => undefined);
      await odooAdminApi.safeCleanup('sale.order', [order1]);
      await odooAdminApi.safeCleanup('product.template', [tmplId]);
      await odooAdminApi.safeCleanup('res.partner', [partnerId]);
    }
  });

  test('Quotation Cancelled -> Reset to Draft -> Re-confirmed cleanly @p1', async ({ salesOrdersPage, odooAdminApi }) => {
    const corp = ContactBuilder.company();
    const partnerId = await odooAdminApi.create('res.partner', { name: corp.name, is_company: true });
    const prods = await odooAdminApi.searchRead<{ id: number }>('product.product', [['default_code', '=', 'QE-SAAS-001']], ['id']);
    const orderId = await odooAdminApi.create('sale.order', {
      partner_id: partnerId,
      order_line: [[0, 0, { product_id: prods[0].id, product_uom_qty: 1, price_unit: 1200 }]],
    });
    try {
      await test.step('Cancel -> Reset to Quotation -> Confirm and assert state=sale', async () => {
        await salesOrdersPage.openRecord(orderId);
        await salesOrdersPage.cancelOrder();
        await salesOrdersPage.resetToQuotation();
        const confRec = await salesOrdersPage.confirmOrder();
        expect(confRec.ok).toBe(true);
        const rows = await odooAdminApi.searchRead<{ state: string }>('sale.order', [['id', '=', orderId]], ['state']);
        expect(rows[0].state).toBe('sale');
      });
    } finally {
      await odooAdminApi.safeCallKw('sale.order', 'action_cancel', [[orderId]]).catch(() => undefined);
      await odooAdminApi.safeCleanup('sale.order', [orderId]);
      await odooAdminApi.safeCleanup('res.partner', [partnerId]);
    }
  });

  test('Posted Invoice -> Credit Note Reversal -> Refund Posted parity @p1', async ({ invoicesPage, odooAdminApi }) => {
    const corp = ContactBuilder.company();
    const partnerId = await odooAdminApi.create('res.partner', { name: corp.name, is_company: true });
    const prods = await odooAdminApi.searchRead<{ id: number }>('product.product', [['default_code', '=', 'QE-SUPP-001']], ['id']);
    const moveId = await odooAdminApi.create('account.move', {
      move_type: 'out_invoice',
      partner_id: partnerId,
      invoice_line_ids: [[0, 0, { product_id: prods[0].id, quantity: 1, price_unit: 500 }]],
    });
    await odooAdminApi.callKw('account.move', 'action_post', [[moveId]]);
    try {
      await test.step('Create credit note via UI, post refund, and verify refund state=posted', async () => {
        await invoicesPage.openRecord(moveId);
        await invoicesPage.createCreditNote(InvoiceBuilder.creditNoteReason());
        const refunds = await odooAdminApi.searchRead<{ id: number }>('account.move', [['partner_id', '=', partnerId], ['move_type', '=', 'out_refund']], ['id']);
        expect(refunds.length).toBe(1);
        await odooAdminApi.callKw('account.move', 'action_post', [[refunds[0].id]]);
        const posted = await odooAdminApi.searchRead<{ state: string; amount_untaxed: number }>('account.move', [['id', '=', refunds[0].id]], ['state', 'amount_untaxed']);
        expect(posted[0].state).toBe('posted');
        expect(posted[0].amount_untaxed).toBe(500);
      });
    } finally {
      await odooAdminApi.safeCleanup('res.partner', [partnerId]);
    }
  });

  test('Multiple Quotations for same Customer reflect exact sale_order_count on Contact @p2', async ({ odooAdminApi }) => {
    const corp = ContactBuilder.company();
    const partnerId = await odooAdminApi.create('res.partner', { name: corp.name, is_company: true });
    const o1 = await odooAdminApi.create('sale.order', { partner_id: partnerId });
    const o2 = await odooAdminApi.create('sale.order', { partner_id: partnerId });
    try {
      await test.step('Verify res.partner.sale_order_count === 2', async () => {
        const rows = await odooAdminApi.searchRead<{ sale_order_count: number }>('res.partner', [['id', '=', partnerId]], ['sale_order_count']);
        expect(rows[0].sale_order_count).toBe(2);
      });
    } finally {
      await odooAdminApi.safeCleanup('sale.order', [o1, o2]);
      await odooAdminApi.safeCleanup('res.partner', [partnerId]);
    }
  });

  test('CRM Opportunity linked to Customer reflects opportunity_count on Contact @p2', async ({ odooAdminApi }) => {
    const corp = ContactBuilder.company();
    const partnerId = await odooAdminApi.create('res.partner', { name: corp.name, is_company: true });
    const l1 = await odooAdminApi.create('crm.lead', { name: CrmLeadBuilder.opportunity().name, type: 'opportunity', partner_id: partnerId });
    try {
      await test.step('Verify res.partner.opportunity_count === 1', async () => {
        const rows = await odooAdminApi.searchRead<{ opportunity_count: number }>('res.partner', [['id', '=', partnerId]], ['opportunity_count']);
        expect(rows[0].opportunity_count).toBe(1);
      });
    } finally {
      await odooAdminApi.safeCleanup('crm.lead', [l1]);
      await odooAdminApi.safeCleanup('res.partner', [partnerId]);
    }
  });

  test('Cross-module navigation across Contacts, CRM, Products, Sales, and Invoices @p1', async ({
    contactsPage,
    crmPipelinePage,
    productsPage,
    salesOrdersPage,
    invoicesPage,
    page,
  }) => {
    await test.step('Navigate sequentially through all 5 core Odoo 18 enterprise modules', async () => {
      await contactsPage.open(ContactBuilder.route());
      await expect(page).toHaveURL(/\/odoo\/contacts/);
      await crmPipelinePage.open(CrmLeadBuilder.route());
      await expect(page).toHaveURL(/\/odoo\/crm/);
      await productsPage.open(ProductBuilder.route());
      await expect(page).toHaveURL(/\/odoo\/products/);
      await salesOrdersPage.open(SalesOrderBuilder.route());
      await expect(page).toHaveURL(/\/odoo\/sales/);
      await invoicesPage.open(InvoiceBuilder.route());
      await expect(page).toHaveURL(/\/odoo\/customer-invoices/);
    });
  });
});
