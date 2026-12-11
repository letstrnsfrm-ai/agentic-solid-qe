import { test, expect } from '@fixtures/app.fixture';
import { ContactBuilder } from '@data/contact.builder';
import { InvoiceBuilder } from '@data/invoice.builder';

test.describe('Odoo Customer Invoices (account.move) State Machine & Payments [@invoicing @regression]', () => {
  test.use({ storageState: '.auth/admin.json' });

  test('Create Draft Customer Invoice via UI with correlated web_save receipt @p0 @smoke', async ({ invoicesPage, odooAdminApi }) => {
    const corp = ContactBuilder.company();
    const partnerId = await odooAdminApi.create('res.partner', { name: corp.name, is_company: true });
    const createdIds: number[] = [];
    try {
      await test.step('Create draft customer invoice with 1 line and verify DB parity', async () => {
        await invoicesPage.open(InvoiceBuilder.route());
        const receipt = await invoicesPage.createInvoice(corp.name, InvoiceBuilder.standardLine());
        expect(receipt.ok).toBe(true);
        expect(receipt.protocolOk).toBe(true);
        const rows = await odooAdminApi.searchRead<{ id: number; state: string; amount_untaxed: number }>(
          'account.move',
          [['partner_id', '=', partnerId], ['move_type', '=', 'out_invoice']],
          ['id', 'state', 'amount_untaxed']
        );
        expect(rows.length).toBe(1);
        expect(rows[0].state).toBe('draft');
        expect(rows[0].amount_untaxed).toBe(1200);
        createdIds.push(rows[0].id);
      });
    } finally {
      await odooAdminApi.safeCleanup('account.move', createdIds);
      await odooAdminApi.safeCleanup('res.partner', [partnerId]);
    }
  });

  test('Post Draft Customer Invoice assigns INV/ sequence and state=posted @p0 @smoke', async ({ invoicesPage, odooAdminApi }) => {
    const corp = ContactBuilder.company();
    const partnerId = await odooAdminApi.create('res.partner', { name: corp.name, is_company: true });
    const prods = await odooAdminApi.searchRead<{ id: number }>('product.product', [['default_code', '=', 'QE-SAAS-001']], ['id']);
    const moveId = await odooAdminApi.create('account.move', {
      move_type: 'out_invoice',
      partner_id: partnerId,
      invoice_line_ids: [[0, 0, { product_id: prods[0].id, quantity: 2, price_unit: 1200 }]],
    });
    try {
      await test.step('Post draft invoice and verify sequence number + posted state', async () => {
        await invoicesPage.openRecord(moveId);
        const receipt = await invoicesPage.postInvoice();
        expect(receipt.ok).toBe(true);
        await expect(invoicesPage.registerPaymentButton).toBeVisible();
        const rows = await odooAdminApi.searchRead<{ name: string; state: string; amount_untaxed: number }>(
          'account.move',
          [['id', '=', moveId]],
          ['name', 'state', 'amount_untaxed']
        );
        expect(rows[0].state).toBe('posted');
        expect(rows[0].name).toMatch(/^INV\//);
        expect(rows[0].amount_untaxed).toBe(2400);
      });
    } finally {
      await odooAdminApi.safeCallKw('account.move', 'button_draft', [[moveId]]).catch(() => undefined);
      await odooAdminApi.safeCallKw('account.move', 'button_cancel', [[moveId]]).catch(() => undefined);
      await odooAdminApi.safeCleanup('account.move', [moveId]);
      await odooAdminApi.safeCleanup('res.partner', [partnerId]);
    }
  });

  test('Register Payment via stacked modal transitions Posted Invoice to Paid/In Payment @p0', async ({ invoicesPage, odooAdminApi }) => {
    const corp = ContactBuilder.company();
    const partnerId = await odooAdminApi.create('res.partner', { name: corp.name, is_company: true });
    const prods = await odooAdminApi.searchRead<{ id: number }>('product.product', [['default_code', '=', 'QE-SAAS-001']], ['id']);
    const moveId = await odooAdminApi.create('account.move', {
      move_type: 'out_invoice',
      partner_id: partnerId,
      invoice_line_ids: [[0, 0, { product_id: prods[0].id, quantity: 1, price_unit: 1200 }]],
    });
    await odooAdminApi.callKw('account.move', 'action_post', [[moveId]]);
    try {
      await test.step('Register full payment via modal and verify amount_residual=0 + Paid ribbon', async () => {
        await invoicesPage.openRecord(moveId);
        await invoicesPage.registerPayment();
        await expect(invoicesPage.paymentRibbon).toBeVisible();
        const rows = await odooAdminApi.searchRead<{ amount_residual: number; payment_state: string }>(
          'account.move',
          [['id', '=', moveId]],
          ['amount_residual', 'payment_state']
        );
        expect(rows[0].amount_residual).toBe(0);
        expect(['paid', 'in_payment']).toContain(rows[0].payment_state);
      });
    } finally {
      await odooAdminApi.safeCleanup('res.partner', [partnerId]);
    }
  });

  test('Reset Posted Invoice to Draft restores editable Draft state @p1', async ({ invoicesPage, odooAdminApi }) => {
    const corp = ContactBuilder.company();
    const partnerId = await odooAdminApi.create('res.partner', { name: corp.name, is_company: true });
    const prods = await odooAdminApi.searchRead<{ id: number }>('product.product', [['default_code', '=', 'QE-SAAS-001']], ['id']);
    const moveId = await odooAdminApi.create('account.move', {
      move_type: 'out_invoice',
      partner_id: partnerId,
      invoice_line_ids: [[0, 0, { product_id: prods[0].id, quantity: 1, price_unit: 1200 }]],
    });
    await odooAdminApi.callKw('account.move', 'action_post', [[moveId]]);
    try {
      await test.step('Reset posted invoice to Draft and confirm state reverts to draft', async () => {
        await invoicesPage.openRecord(moveId);
        const receipt = await invoicesPage.resetToDraft();
        expect(receipt.ok).toBe(true);
        await expect(invoicesPage.confirmButton).toBeVisible();
        const rows = await odooAdminApi.searchRead<{ state: string }>('account.move', [['id', '=', moveId]], ['state']);
        expect(rows[0].state).toBe('draft');
      });
    } finally {
      await odooAdminApi.safeCleanup('account.move', [moveId]);
      await odooAdminApi.safeCleanup('res.partner', [partnerId]);
    }
  });

  test('Cancel Draft Customer Invoice transitions state to cancel @p1', async ({ invoicesPage, odooAdminApi }) => {
    const corp = ContactBuilder.company();
    const partnerId = await odooAdminApi.create('res.partner', { name: corp.name, is_company: true });
    const prods = await odooAdminApi.searchRead<{ id: number }>('product.product', [['default_code', '=', 'QE-SAAS-001']], ['id']);
    const moveId = await odooAdminApi.create('account.move', {
      move_type: 'out_invoice',
      partner_id: partnerId,
      invoice_line_ids: [[0, 0, { product_id: prods[0].id, quantity: 1, price_unit: 1200 }]],
    });
    try {
      await test.step('Cancel draft invoice and verify state=cancel', async () => {
        await invoicesPage.openRecord(moveId);
        const receipt = await invoicesPage.cancelInvoice();
        expect(receipt.ok).toBe(true);
        const rows = await odooAdminApi.searchRead<{ state: string }>('account.move', [['id', '=', moveId]], ['state']);
        expect(rows[0].state).toBe('cancel');
      });
    } finally {
      await odooAdminApi.safeCleanup('account.move', [moveId]);
      await odooAdminApi.safeCleanup('res.partner', [partnerId]);
    }
  });

  test('Create Credit Note from Posted Invoice via Reversal Wizard modal @p0', async ({ invoicesPage, odooAdminApi }) => {
    const corp = ContactBuilder.company();
    const reason = InvoiceBuilder.creditNoteReason();
    const partnerId = await odooAdminApi.create('res.partner', { name: corp.name, is_company: true });
    const prods = await odooAdminApi.searchRead<{ id: number }>('product.product', [['default_code', '=', 'QE-SAAS-001']], ['id']);
    const moveId = await odooAdminApi.create('account.move', {
      move_type: 'out_invoice',
      partner_id: partnerId,
      invoice_line_ids: [[0, 0, { product_id: prods[0].id, quantity: 1, price_unit: 1200 }]],
    });
    await odooAdminApi.callKw('account.move', 'action_post', [[moveId]]);
    try {
      await test.step('Reverse posted invoice via Credit Note modal and verify out_refund created', async () => {
        await invoicesPage.openRecord(moveId);
        await invoicesPage.createCreditNote(reason);
        const refunds = await odooAdminApi.searchRead<{ id: number; move_type: string; amount_untaxed: number }>(
          'account.move',
          [['partner_id', '=', partnerId], ['move_type', '=', 'out_refund']],
          ['id', 'move_type', 'amount_untaxed']
        );
        expect(refunds.length).toBe(1);
        expect(refunds[0].amount_untaxed).toBe(1200);
      });
    } finally {
      await odooAdminApi.safeCleanup('res.partner', [partnerId]);
    }
  });

  test('Search Customer Invoices by partner name isolates matching invoice @p1', async ({ invoicesPage, odooAdminApi }) => {
    const corp = ContactBuilder.company();
    const partnerId = await odooAdminApi.create('res.partner', { name: corp.name, is_company: true });
    const moveId = await odooAdminApi.create('account.move', { move_type: 'out_invoice', partner_id: partnerId });
    try {
      await test.step('Search unique customer name on /odoo/customer-invoices', async () => {
        await invoicesPage.open(InvoiceBuilder.route());
        await invoicesPage.search(corp.name);
        await expect(invoicesPage.listRow(corp.name)).toBeVisible();
      });
    } finally {
      await odooAdminApi.safeCleanup('account.move', [moveId]);
      await odooAdminApi.safeCleanup('res.partner', [partnerId]);
    }
  });

});
