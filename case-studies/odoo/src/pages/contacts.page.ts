import { Locator, Page } from '@playwright/test';
import { captureMutationReceipt, RpcMutationReceipt } from '@shared/api/mutation-receipt.helper';
import {
  confirmOdooDialog,
  fillMany2One,
  openOdooActionMenu,
  saveOdooForm,
  searchOdoo,
  switchOdooView,
  waitOdooActionReady,
} from '@shared/ui/odoo-widgets';
import { ContactPayload } from '@data/contact.builder';

/**
 * Odoo 18 Contacts Page Object (`src/pages/contacts.page.ts`).
 * Zero `expect()` calls.
 */
export class ContactsPage {
  readonly newButton: Locator;
  readonly nameInput: Locator;
  readonly emailInput: Locator;
  readonly phoneInput: Locator;
  readonly cityInput: Locator;
  readonly companyRadio: Locator;
  readonly individualRadio: Locator;
  readonly parentCompanyInput: Locator;
  readonly kanbanView: Locator;
  readonly listView: Locator;
  readonly formSheet: Locator;
  readonly archivedRibbon: Locator;

  constructor(private readonly page: Page) {
    this.newButton = page.locator('button.o-kanban-button-new, button.o_list_button_add, button.o_form_button_create').first();
    this.nameInput = page.locator('div[name="name"] input').first();
    this.emailInput = page.locator('div[name="email"] input').first();
    this.phoneInput = page.locator('div[name="phone"] input').first();
    this.cityInput = page.locator('div[name="city"] input').first();
    this.companyRadio = page.locator('div[name="company_type"] input[data-value="company"]');
    this.individualRadio = page.locator('div[name="company_type"] input[data-value="person"]');
    this.parentCompanyInput = page.locator('div[name="parent_id"] input').first();
    this.kanbanView = page.locator('.o_kanban_view');
    this.listView = page.locator('.o_list_view');
    this.formSheet = page.locator('.o_form_sheet');
    this.archivedRibbon = page.locator('.ribbon', { hasText: /Archived/i });
  }

  async open(route = '/odoo/contacts'): Promise<void> {
    await this.page.goto(route, { waitUntil: 'domcontentloaded' });
    await waitOdooActionReady(this.page);
  }

  async openRecord(partnerId: number): Promise<void> {
    await this.page.goto(`/odoo/contacts/${partnerId}`, { waitUntil: 'domcontentloaded' });
    await this.formSheet.waitFor({ state: 'visible', timeout: 15_000 });
  }

  async startNewContact(): Promise<void> {
    await this.newButton.waitFor({ state: 'visible', timeout: 10_000 });
    await this.newButton.click();
    await this.nameInput.waitFor({ state: 'visible', timeout: 10_000 });
  }

  async createContact(payload: ContactPayload): Promise<RpcMutationReceipt> {
    await this.startNewContact();
    if (payload.companyType === 'company') {
      await this.companyRadio.check();
    } else {
      await this.individualRadio.check();
    }
    await this.nameInput.fill(payload.name);
    await this.emailInput.fill(payload.email);
    await this.phoneInput.fill(payload.phone);
    await this.cityInput.fill(payload.city);
    return captureMutationReceipt(
      this.page,
      { urlPattern: '/web/dataset/call_kw/res.partner/web_save', method: 'POST', timeoutMs: 15_000 },
      () => saveOdooForm(this.page)
    );
  }

  async updateContactDetails(details: { email: string; phone: string; city: string }): Promise<RpcMutationReceipt> {
    await this.emailInput.fill(details.email);
    await this.phoneInput.fill(details.phone);
    await this.cityInput.fill(details.city);
    return captureMutationReceipt(
      this.page,
      { urlPattern: '/web/dataset/call_kw/res.partner/web_save', method: 'POST', timeoutMs: 15_000 },
      () => saveOdooForm(this.page)
    );
  }

  async linkParentCompany(companyName: string): Promise<RpcMutationReceipt> {
    await fillMany2One(this.page, this.parentCompanyInput, companyName);
    return captureMutationReceipt(
      this.page,
      { urlPattern: '/web/dataset/call_kw/res.partner/web_save', method: 'POST', timeoutMs: 15_000 },
      () => saveOdooForm(this.page)
    );
  }

  async attemptSaveEmpty(): Promise<void> {
    await this.startNewContact();
    await this.nameInput.fill('');
    await saveOdooForm(this.page);
  }

  async search(query: string): Promise<void> {
    await searchOdoo(this.page, query);
  }

  async switchView(view: 'kanban' | 'list'): Promise<void> {
    await switchOdooView(this.page, view);
  }

  async archiveCurrent(): Promise<void> {
    await openOdooActionMenu(this.page, /^Archive$/i);
    await confirmOdooDialog(this.page, /^Archive$/i);
  }

  async unarchiveCurrent(): Promise<void> {
    await openOdooActionMenu(this.page, /^Unarchive$/i);
  }

  async duplicateCurrent(): Promise<RpcMutationReceipt> {
    return captureMutationReceipt(
      this.page,
      { urlPattern: '/web/dataset/call_kw/res.partner/copy', method: 'POST', timeoutMs: 15_000 },
      () => openOdooActionMenu(this.page, /^Duplicate$/i)
    );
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
      { urlPattern: '/web/dataset/call_kw/res.partner/unlink', method: 'POST', timeoutMs: 15_000 },
      () => confirmOdooDialog(this.page, /^Delete$/i)
    );
  }
}
