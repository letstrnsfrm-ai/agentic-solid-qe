import { Locator, Page } from '@playwright/test';
import { captureMutationReceipt, RpcMutationReceipt } from '@shared/api/mutation-receipt.helper';
import {
  addOne2ManyProductLine,
  confirmOdooDialog,
  fillMany2One,
  openOdooActionMenu,
  postChatterLogNote,
  saveOdooForm,
  searchOdoo,
  switchOdooView,
  waitOdooActionReady,
} from '@shared/ui/odoo-widgets';
import { SalesLinePayload } from '@data/sales-order.builder';

/**
 * Odoo 18 Sales Orders & Quotations Page Object (`src/pages/sales-orders.page.ts`).
 * Zero `expect()` calls.
 */
export class SalesOrdersPage {
  readonly newButton: Locator;
  readonly customerInput: Locator;
  readonly orderLinesSection: Locator;
  readonly confirmButton: Locator;
  readonly cancelButton: Locator;
  readonly setToQuotationButton: Locator;
  readonly createInvoiceButton: Locator;
  readonly totalAmount: Locator;
  readonly statusBar: Locator;
  readonly formSheet: Locator;
  readonly listView: Locator;
  readonly kanbanView: Locator;
  readonly noteEditor: Locator;
  readonly chatterMessages: Locator;

  constructor(private readonly page: Page) {
    this.newButton = page.locator('button.o_list_button_add, button.o-kanban-button-new, button.o_form_button_create').first();
    this.customerInput = page.locator('div[name="partner_id"] input').first();
    this.orderLinesSection = page.locator('div[name="order_line"]').first();
    this.confirmButton = page.locator('button[name="action_confirm"]').first();
    this.cancelButton = page.locator('button[name="action_cancel"]').first();
    this.setToQuotationButton = page.locator('button[name="action_draft"]').first();
    this.createInvoiceButton = page.locator('button#create_invoice, button[name*="sale_advance_payment_inv"]').first();
    this.totalAmount = page.locator('div[name="tax_totals"] .o_tax_group_amount_value, td.o_td_label + td').last();
    this.statusBar = page.locator('.o_statusbar_status');
    this.formSheet = page.locator('.o_form_sheet');
    this.listView = page.locator('.o_list_view');
    this.kanbanView = page.locator('.o_kanban_view');
    this.noteEditor = page.locator('div[name="note"] .odoo-editor-editable, div[name="note"] textarea').first();
    this.chatterMessages = page.locator('.o-mail-Message-body');
  }

  async open(route = '/odoo/sales'): Promise<void> {
    await this.page.goto(route, { waitUntil: 'domcontentloaded' });
    await waitOdooActionReady(this.page);
  }

  async openRecord(orderId: number): Promise<void> {
    await this.page.goto(`/odoo/sales/${orderId}`, { waitUntil: 'domcontentloaded' });
    await this.formSheet.waitFor({ state: 'visible', timeout: 15_000 });
  }

  async startNewQuotation(): Promise<void> {
    await this.newButton.waitFor({ state: 'visible', timeout: 10_000 });
    await this.newButton.click();
    await this.customerInput.waitFor({ state: 'visible', timeout: 10_000 });
  }

  async createQuotation(customerName: string, lines: SalesLinePayload[]): Promise<RpcMutationReceipt> {
    await this.startNewQuotation();
    await fillMany2One(this.page, this.customerInput, customerName);
    for (const line of lines) {
      await addOne2ManyProductLine(this.page, 'div[name="order_line"]', line.productName, line.quantity, line.unitPrice);
    }
    return captureMutationReceipt(
      this.page,
      { urlPattern: '/web/dataset/call_kw/sale.order/web_save', method: 'POST', timeoutMs: 15_000 },
      () => saveOdooForm(this.page)
    );
  }

  async addProductLine(line: SalesLinePayload): Promise<RpcMutationReceipt> {
    await addOne2ManyProductLine(this.page, 'div[name="order_line"]', line.productName, line.quantity, line.unitPrice);
    return captureMutationReceipt(
      this.page,
      { urlPattern: '/web/dataset/call_kw/sale.order/web_save', method: 'POST', timeoutMs: 15_000 },
      () => saveOdooForm(this.page)
    );
  }

  async deleteFirstOrderLine(): Promise<RpcMutationReceipt> {
    await this.orderLinesSection.locator('button[name="delete"], td.o_list_record_remove button').first().click();
    return captureMutationReceipt(
      this.page,
      { urlPattern: '/web/dataset/call_kw/sale.order/web_save', method: 'POST', timeoutMs: 15_000 },
      () => saveOdooForm(this.page)
    );
  }

  async confirmOrder(): Promise<RpcMutationReceipt> {
    await this.confirmButton.waitFor({ state: 'visible', timeout: 10_000 });
    return captureMutationReceipt(
      this.page,
      { urlPattern: '/web/dataset/call_button', method: 'POST', requestBodyMatch: 'action_confirm', timeoutMs: 15_000 },
      () => this.confirmButton.click()
    );
  }

  async cancelOrder(): Promise<void> {
    await this.cancelButton.waitFor({ state: 'visible', timeout: 10_000 });
    await this.cancelButton.click();
    const modal = this.page.getByRole('dialog').last();
    if (await modal.isVisible({ timeout: 2_000 }).catch(() => false)) {
      await modal.getByRole('button', { name: /Cancel/i }).first().click();
      await modal.waitFor({ state: 'hidden', timeout: 10_000 }).catch(() => undefined);
    }
  }

  async resetToQuotation(): Promise<RpcMutationReceipt> {
    await this.setToQuotationButton.waitFor({ state: 'visible', timeout: 10_000 });
    return captureMutationReceipt(
      this.page,
      { urlPattern: '/web/dataset/call_button', method: 'POST', requestBodyMatch: 'action_draft', timeoutMs: 15_000 },
      () => this.setToQuotationButton.click()
    );
  }

  async createRegularInvoiceViaWizard(): Promise<void> {
    await this.createInvoiceButton.waitFor({ state: 'visible', timeout: 10_000 });
    await this.createInvoiceButton.click();
    await confirmOdooDialog(this.page, /Create Draft|Create Invoice/i);
    await this.page.locator('button[name="action_post"]').waitFor({ state: 'visible', timeout: 15_000 });
  }

  async duplicateCurrent(): Promise<RpcMutationReceipt> {
    return captureMutationReceipt(
      this.page,
      { urlPattern: '/web/dataset/call_kw/sale.order/copy', method: 'POST', timeoutMs: 15_000 },
      () => openOdooActionMenu(this.page, /^Duplicate$/i)
    );
  }

  async addLogNote(text: string): Promise<void> {
    await postChatterLogNote(this.page, text);
  }

  get validationFeedback(): Locator {
    return this.page.getByRole('alert').or(this.page.locator('.o_field_invalid')).first();
  }

  get invoicePostButton(): Locator {
    return this.page.locator('button[name="action_post"]').first();
  }

  listRow(text: string): Locator {
    return this.page.locator('tr.o_data_row', { hasText: text }).first();
  }

  async attemptSaveEmpty(): Promise<void> {
    await this.startNewQuotation();
    await saveOdooForm(this.page);
  }

  async search(query: string): Promise<void> {
    await searchOdoo(this.page, query);
  }

  async switchView(view: 'list' | 'kanban'): Promise<void> {
    await switchOdooView(this.page, view);
  }
}
