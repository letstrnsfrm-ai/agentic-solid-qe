import { Locator, Page } from '@playwright/test';
import { captureMutationReceipt, RpcMutationReceipt } from '@shared/api/mutation-receipt.helper';
import {
  confirmOdooDialog,
  openOdooActionMenu,
  saveOdooForm,
  searchOdoo,
  switchOdooView,
  waitOdooActionReady,
} from '@shared/ui/odoo-widgets';
import { ProductPayload } from '@data/product.builder';

/**
 * Odoo 18 Products Catalog Page Object (`src/pages/products.page.ts`).
 * Zero `expect()` calls.
 */
export class ProductsPage {
  readonly newButton: Locator;
  readonly nameInput: Locator;
  readonly listPriceInput: Locator;
  readonly defaultCodeInput: Locator;
  readonly serviceRadio: Locator;
  readonly consuRadio: Locator;
  readonly kanbanView: Locator;
  readonly listView: Locator;
  readonly formSheet: Locator;
  readonly archivedRibbon: Locator;

  constructor(private readonly page: Page) {
    this.newButton = page.locator('button.o-kanban-button-new, button.o_list_button_add, button.o_form_button_create').first();
    this.nameInput = page.locator('div[name="name"] input, div[name="name"] textarea').first();
    this.listPriceInput = page.locator('div[name="list_price"] input').first();
    this.defaultCodeInput = page.locator('div[name="default_code"] input').first();
    this.serviceRadio = page.locator('div[name="type"] input[data-value="service"]');
    this.consuRadio = page.locator('div[name="type"] input[data-value="consu"]');
    this.kanbanView = page.locator('.o_kanban_view');
    this.listView = page.locator('.o_list_view');
    this.formSheet = page.locator('.o_form_sheet');
    this.archivedRibbon = page.locator('.ribbon', { hasText: /Archived/i });
  }

  async open(route = '/odoo/products'): Promise<void> {
    await this.page.goto(route, { waitUntil: 'domcontentloaded' });
    await waitOdooActionReady(this.page);
  }

  async openRecord(templateId: number): Promise<void> {
    await this.page.goto(`/odoo/products/${templateId}`, { waitUntil: 'domcontentloaded' });
    await this.formSheet.waitFor({ state: 'visible', timeout: 15_000 });
  }

  async startNewProduct(): Promise<void> {
    await this.newButton.waitFor({ state: 'visible', timeout: 10_000 });
    await this.newButton.click();
    await this.nameInput.waitFor({ state: 'visible', timeout: 10_000 });
  }

  async createProduct(payload: ProductPayload): Promise<RpcMutationReceipt> {
    await this.startNewProduct();
    await this.nameInput.fill(payload.name);
    if (payload.type === 'service') {
      await this.serviceRadio.check();
    } else {
      await this.consuRadio.check();
    }
    await this.listPriceInput.fill(String(payload.listPrice));
    if (await this.defaultCodeInput.isVisible().catch(() => false)) {
      await this.defaultCodeInput.fill(payload.defaultCode);
    }
    return captureMutationReceipt(
      this.page,
      { urlPattern: '/web/dataset/call_kw/product.template/web_save', method: 'POST', timeoutMs: 15_000 },
      () => saveOdooForm(this.page)
    );
  }

  async updatePrice(newPrice: number): Promise<RpcMutationReceipt> {
    await this.listPriceInput.click();
    await this.listPriceInput.fill(String(newPrice));
    return captureMutationReceipt(
      this.page,
      { urlPattern: '/web/dataset/call_kw/product.template/web_save', method: 'POST', timeoutMs: 15_000 },
      () => saveOdooForm(this.page)
    );
  }

  async attemptSaveEmpty(): Promise<void> {
    await this.startNewProduct();
    await this.nameInput.fill('');
    await saveOdooForm(this.page);
  }

  async search(query: string): Promise<void> {
    await searchOdoo(this.page, query);
  }

  async switchView(view: 'kanban' | 'list'): Promise<void> {
    await switchOdooView(this.page, view);
  }

  async duplicateCurrent(): Promise<RpcMutationReceipt> {
    return captureMutationReceipt(
      this.page,
      { urlPattern: '/web/dataset/call_kw/product.template/copy', method: 'POST', timeoutMs: 15_000 },
      () => openOdooActionMenu(this.page, /^Duplicate$/i)
    );
  }

  async archiveCurrent(): Promise<void> {
    await openOdooActionMenu(this.page, /^Archive$/i);
    await confirmOdooDialog(this.page, /^Archive$/i);
  }

  get validationFeedback(): Locator {
    return this.page.getByRole('alert').or(this.page.locator('.o_field_invalid')).first();
  }

  kanbanCard(name: string): Locator {
    return this.page.locator('.o_kanban_record', { hasText: name }).first();
  }

  listRow(name: string): Locator {
    return this.page.locator('tr.o_data_row', { hasText: name }).first();
  }

  async deleteCurrent(): Promise<RpcMutationReceipt> {
    await openOdooActionMenu(this.page, /^Delete$/i);
    return captureMutationReceipt(
      this.page,
      { urlPattern: '/web/dataset/call_kw/product.template/unlink', method: 'POST', timeoutMs: 15_000 },
      () => confirmOdooDialog(this.page, /^Delete$/i)
    );
  }
}
