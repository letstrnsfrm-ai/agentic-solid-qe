import { Locator, Page } from '@playwright/test';
import { captureMutationReceipt, RpcMutationReceipt } from '@shared/api/mutation-receipt.helper';
import {
  addOne2ManyProductLine,
  confirmOdooDialog,
  fillMany2One,
  postChatterLogNote,
  saveOdooForm,
  searchOdoo,
  waitOdooActionReady,
} from '@shared/ui/odoo-widgets';
import { InvoiceLinePayload } from '@data/invoice.builder';

/**
 * Odoo 18 Customer Invoices Page Object (`src/pages/invoices.page.ts`).
 * Zero `expect()` calls.
 */
export class InvoicesPage {
  readonly newButton: Locator;
  readonly customerInput: Locator;
  readonly confirmButton: Locator;
  readonly registerPaymentButton: Locator;
  readonly resetToDraftButton: Locator;
  readonly cancelButton: Locator;
  readonly creditNoteButton: Locator;
  readonly statusBar: Locator;
  readonly formSheet: Locator;
  readonly paymentRibbon: Locator;
  readonly chatterMessages: Locator;

  constructor(private readonly page: Page) {
    this.newButton = page.locator('button.o_list_button_add, button.o_form_button_create').first();
    this.customerInput = page.locator('div[name="partner_id"] input').first();
    this.confirmButton = page.locator('button[name="action_post"]').first();
    this.registerPaymentButton = page.locator('button[name="action_register_payment"]').first();
    this.resetToDraftButton = page.locator('button[name="button_draft"]').first();
    this.cancelButton = page.locator('button[name="button_cancel"]').first();
    this.creditNoteButton = page.locator('button[name="action_reverse"]').first();
    this.statusBar = page.locator('.o_statusbar_status');
    this.formSheet = page.locator('.o_form_sheet');
    this.paymentRibbon = page.locator('.ribbon', { hasText: /In Payment|Paid/i });
    this.chatterMessages = page.locator('.o-mail-Message-body');
  }

  async open(route = '/odoo/customer-invoices'): Promise<void> {
    await this.page.goto(route, { waitUntil: 'domcontentloaded' });
    await waitOdooActionReady(this.page);
  }

  async openRecord(moveId: number): Promise<void> {
    await this.page.goto(`/odoo/customer-invoices/${moveId}`, { waitUntil: 'domcontentloaded' });
    await this.formSheet.waitFor({ state: 'visible', timeout: 15_000 });
  }

  async createInvoice(customerName: string, line: InvoiceLinePayload): Promise<RpcMutationReceipt> {
    await this.newButton.waitFor({ state: 'visible', timeout: 10_000 });
    await this.newButton.click();
    await this.customerInput.waitFor({ state: 'visible', timeout: 10_000 });
    await fillMany2One(this.page, this.customerInput, customerName);
    await addOne2ManyProductLine(this.page, 'div[name="invoice_line_ids"]', line.productName, line.quantity, line.unitPrice);
    return captureMutationReceipt(
      this.page,
      { urlPattern: '/web/dataset/call_kw/account.move/web_save', method: 'POST', timeoutMs: 15_000 },
      () => saveOdooForm(this.page)
    );
  }

  async postInvoice(): Promise<RpcMutationReceipt> {
    await this.confirmButton.waitFor({ state: 'visible', timeout: 10_000 });
    return captureMutationReceipt(
      this.page,
      { urlPattern: '/web/dataset/call_button', method: 'POST', requestBodyMatch: 'action_post', timeoutMs: 15_000 },
      () => this.confirmButton.click()
    );
  }

  async registerPayment(): Promise<void> {
    await this.registerPaymentButton.waitFor({ state: 'visible', timeout: 10_000 });
    await this.registerPaymentButton.click();
    await confirmOdooDialog(this.page, /Create Payment/i);
  }

  async resetToDraft(): Promise<RpcMutationReceipt> {
    await this.resetToDraftButton.waitFor({ state: 'visible', timeout: 10_000 });
    return captureMutationReceipt(
      this.page,
      { urlPattern: '/web/dataset/call_button', method: 'POST', requestBodyMatch: 'button_draft', timeoutMs: 15_000 },
      () => this.resetToDraftButton.click()
    );
  }

  async cancelInvoice(): Promise<RpcMutationReceipt> {
    await this.cancelButton.waitFor({ state: 'visible', timeout: 10_000 });
    return captureMutationReceipt(
      this.page,
      { urlPattern: '/web/dataset/call_button', method: 'POST', requestBodyMatch: 'button_cancel', timeoutMs: 15_000 },
      () => this.cancelButton.click()
    );
  }

  async createCreditNote(reason: string): Promise<void> {
    await this.creditNoteButton.waitFor({ state: 'visible', timeout: 10_000 });
    await this.creditNoteButton.click();
    const modal = this.page.getByRole('dialog').last();
    await modal.waitFor({ state: 'visible', timeout: 10_000 });
    const reasonInput = modal.locator('div[name="reason"] input').first();
    if (await reasonInput.isVisible().catch(() => false)) {
      await reasonInput.fill(reason);
    }
    await modal.getByRole('button', { name: /Reverse/i }).first().click();
    await modal.waitFor({ state: 'hidden', timeout: 10_000 }).catch(() => undefined);
  }

  async addLogNote(text: string): Promise<void> {
    await postChatterLogNote(this.page, text);
  }

  get activeDialog(): Locator {
    return this.page.getByRole('dialog').last();
  }

  listRow(text: string): Locator {
    return this.page.locator('tr.o_data_row', { hasText: text }).first();
  }

  async search(query: string): Promise<void> {
    await searchOdoo(this.page, query);
  }
}
