import { test, expect } from '@fixtures/app.fixture';
import { ContactBuilder } from '@data/contact.builder';
import { InvoiceBuilder } from '@data/invoice.builder';

test.describe('Odoo Customer Invoices (account.move) State Machine & Payments [@invoicing @regression]', () => {
  test.use({ storageState: '.auth/admin.json' });

  test('Posting an empty invoice without lines returns JSON-RPC UserError dialog @p1', async ({ invoicesPage, odooAdminApi }) => {
    const corp = ContactBuilder.company();
    const partnerId = await odooAdminApi.create('res.partner', { name: corp.name, is_company: true });
    const moveId = await odooAdminApi.create('account.move', { move_type: 'out_invoice', partner_id: partnerId });
    try {
      await test.step('Attempt to post empty invoice and verify HTTP 200 protocolOk=false UserError', async () => {
        await invoicesPage.openRecord(moveId);
        const receipt = await invoicesPage.postInvoice();
        expect(receipt.status).toBe(200);
        expect(receipt.protocolOk).toBe(false);
        expect(receipt.rpcError).toBeTruthy();
        await expect(invoicesPage.activeDialog).toBeVisible();
      });
    } finally {
      await odooAdminApi.safeCleanup('account.move', [moveId]);
      await odooAdminApi.safeCleanup('res.partner', [partnerId]);
    }
  });

  test('Post a Chatter Log Note on Customer Invoice persists across reload @p2', async ({ invoicesPage, odooAdminApi, page }) => {
    const corp = ContactBuilder.company();
    const note = InvoiceBuilder.logNote();
    const partnerId = await odooAdminApi.create('res.partner', { name: corp.name, is_company: true });
    const moveId = await odooAdminApi.create('account.move', { move_type: 'out_invoice', partner_id: partnerId });
    try {
      await test.step('Log audit note in invoice chatter and confirm reload persistence', async () => {
        await invoicesPage.openRecord(moveId);
        await invoicesPage.addLogNote(note);
        await expect(invoicesPage.chatterMessages.filter({ hasText: note }).first()).toBeVisible();
        await page.reload({ waitUntil: 'domcontentloaded' });
        await invoicesPage.formSheet.waitFor({ state: 'visible' });
        await expect(invoicesPage.chatterMessages.filter({ hasText: note }).first()).toBeVisible();
      });
    } finally {
      await odooAdminApi.safeCleanup('account.move', [moveId]);
      await odooAdminApi.safeCleanup('res.partner', [partnerId]);
    }
  });

  test('Credit Notes route (/odoo/credit-notes) lists customer refunds @p1', async ({ invoicesPage, odooAdminApi }) => {
    const corp = ContactBuilder.company();
    const partnerId = await odooAdminApi.create('res.partner', { name: corp.name, is_company: true });
    const prods = await odooAdminApi.searchRead<{ id: number }>('product.product', [['default_code', '=', 'QE-SUPP-001']], ['id']);
    const refundId = await odooAdminApi.create('account.move', {
      move_type: 'out_refund',
      partner_id: partnerId,
      invoice_line_ids: [[0, 0, { product_id: prods[0].id, quantity: 1, price_unit: 500 }]],
    });
    try {
      await test.step('Open /odoo/credit-notes and locate customer refund row', async () => {
        await invoicesPage.open(InvoiceBuilder.creditNotesRoute());
        await invoicesPage.search(corp.name);
        await expect(invoicesPage.listRow(corp.name)).toBeVisible();
      });
    } finally {
      await odooAdminApi.safeCleanup('account.move', [refundId]);
      await odooAdminApi.safeCleanup('res.partner', [partnerId]);
    }
  });

  test('Multi-line Customer Invoice computes exact untaxed sum via RPC @api-contract', async ({ odooAdminApi }) => {
    const corp = ContactBuilder.company();
    const partnerId = await odooAdminApi.create('res.partner', { name: corp.name, is_company: true });
    const prods = await odooAdminApi.searchRead<{ id: number }>('product.product', [['default_code', 'in', ['QE-SAAS-001', 'QE-IMPL-001']]], ['id']);
    const moveId = await odooAdminApi.create('account.move', {
      move_type: 'out_invoice',
      partner_id: partnerId,
      invoice_line_ids: [
        [0, 0, { product_id: prods[0].id, quantity: 2, price_unit: 1200 }],
        [0, 0, { product_id: prods[1].id, quantity: 3, price_unit: 250 }],
      ],
    });
    try {
      await test.step('Verify 2*1200 + 3*250 = 3150 untaxed total', async () => {
        const rows = await odooAdminApi.searchRead<{ amount_untaxed: number }>('account.move', [['id', '=', moveId]], ['amount_untaxed']);
        expect(rows[0].amount_untaxed).toBe(3150);
      });
    } finally {
      await odooAdminApi.safeCleanup('account.move', [moveId]);
      await odooAdminApi.safeCleanup('res.partner', [partnerId]);
    }
  });

  test('Posted Customer Invoice cannot be unlinked directly (JSON-RPC UserError oracle) @api-contract', async ({ odooAdminApi }) => {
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
      await test.step('Attempt unlink on posted invoice and assert HTTP 200 protocolOk=false UserError', async () => {
        const res = await odooAdminApi.safeCallKw('account.move', 'unlink', [[moveId]]);
        expect(res.status).toBe(200);
        expect(res.protocolOk).toBe(false);
        expect(res.rpcErrorType).toMatch(/UserError/i);
      });
    } finally {
      await odooAdminApi.safeCallKw('account.move', 'button_draft', [[moveId]]).catch(() => undefined);
      await odooAdminApi.safeCallKw('account.move', 'button_cancel', [[moveId]]).catch(() => undefined);
      await odooAdminApi.safeCleanup('account.move', [moveId]);
      await odooAdminApi.safeCleanup('res.partner', [partnerId]);
    }
  });

  test('account.move Draft -> Posted -> Draft -> Cancelled lifecycle contract @api-contract', async ({ odooAdminApi }) => {
    const corp = ContactBuilder.company();
    const partnerId = await odooAdminApi.create('res.partner', { name: corp.name, is_company: true });
    const prods = await odooAdminApi.searchRead<{ id: number }>('product.product', [['default_code', '=', 'QE-SUPP-001']], ['id']);
    const moveId = await odooAdminApi.create('account.move', {
      move_type: 'out_invoice',
      partner_id: partnerId,
      invoice_line_ids: [[0, 0, { product_id: prods[0].id, quantity: 1, price_unit: 500 }]],
    });
    try {
      await test.step('Walk full state machine via RPC and assert each transition', async () => {
        await odooAdminApi.callKw('account.move', 'action_post', [[moveId]]);
        const posted = await odooAdminApi.searchRead<{ state: string }>('account.move', [['id', '=', moveId]], ['state']);
        expect(posted[0].state).toBe('posted');

        await odooAdminApi.callKw('account.move', 'button_draft', [[moveId]]);
        const drafted = await odooAdminApi.searchRead<{ state: string }>('account.move', [['id', '=', moveId]], ['state']);
        expect(drafted[0].state).toBe('draft');

        await odooAdminApi.callKw('account.move', 'button_cancel', [[moveId]]);
        const cancelled = await odooAdminApi.searchRead<{ state: string }>('account.move', [['id', '=', moveId]], ['state']);
        expect(cancelled[0].state).toBe('cancel');
      });
    } finally {
      await odooAdminApi.safeCleanup('account.move', [moveId]);
      await odooAdminApi.safeCleanup('res.partner', [partnerId]);
    }
  });

  test('Posted Customer Invoice residual equals total before payment @api-contract', async ({ odooAdminApi }) => {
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
      await test.step('Verify unpaid posted invoice has amount_residual === amount_total', async () => {
        const rows = await odooAdminApi.searchRead<{ amount_total: number; amount_residual: number; payment_state: string }>(
          'account.move',
          [['id', '=', moveId]],
          ['amount_total', 'amount_residual', 'payment_state']
        );
        expect(rows[0].amount_residual).toBe(rows[0].amount_total);
        expect(rows[0].payment_state).toBe('not_paid');
      });
    } finally {
      await odooAdminApi.safeCallKw('account.move', 'button_draft', [[moveId]]).catch(() => undefined);
      await odooAdminApi.safeCallKw('account.move', 'button_cancel', [[moveId]]).catch(() => undefined);
      await odooAdminApi.safeCleanup('account.move', [moveId]);
      await odooAdminApi.safeCleanup('res.partner', [partnerId]);
    }
  });
});
