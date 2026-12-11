import { Locator, Page } from '@playwright/test';
import { captureMutationReceipt, RpcMutationReceipt } from '@shared/api/mutation-receipt.helper';
import {
  confirmOdooDialog,
  saveOdooForm,
  searchOdoo,
  switchOdooView,
  waitOdooActionReady,
} from '@shared/ui/odoo-widgets';
import { CrmLeadPayload } from '@data/crm-lead.builder';

/**
 * Odoo 18 CRM Pipeline Page Object (`src/pages/crm-pipeline.page.ts`).
 * Zero `expect()` calls.
 */
export class CrmPipelinePage {
  readonly newButton: Locator;
  readonly quickAddOpportunity: Locator;
  readonly quickAddRevenue: Locator;
  readonly quickAddEmail: Locator;
  readonly quickAddSubmit: Locator;
  readonly formSheet: Locator;
  readonly nameInput: Locator;
  readonly probabilityInput: Locator;
  readonly wonButton: Locator;
  readonly lostButton: Locator;
  readonly restoreButton: Locator;
  readonly newQuotationButton: Locator;
  readonly kanbanView: Locator;
  readonly listView: Locator;
  readonly pivotView: Locator;
  readonly graphView: Locator;
  readonly lostRibbon: Locator;
  readonly wonRibbon: Locator;

  constructor(private readonly page: Page) {
    this.newButton = page.locator('button.o-kanban-button-new, button.o_list_button_add').first();
    this.quickAddOpportunity = page.locator('.o_kanban_quick_create div[name="name"] input').first();
    this.quickAddRevenue = page.locator('.o_kanban_quick_create div[name="expected_revenue"] input').first();
    this.quickAddEmail = page.locator('.o_kanban_quick_create div[name="email_from"] input').first();
    this.quickAddSubmit = page.locator('.o_kanban_quick_create button.o_kanban_add').first();
    this.formSheet = page.locator('.o_form_sheet');
    this.nameInput = page.locator('div[name="name"] input, div[name="name"] textarea').first();
    this.probabilityInput = page.locator('div[name="probability"] input').first();
    this.wonButton = page.getByRole('button', { name: 'Won', exact: true });
    this.lostButton = page.getByRole('button', { name: 'Lost', exact: true }).first();
    this.restoreButton = page.getByRole('button', { name: 'Restore', exact: true }).first();
    this.newQuotationButton = page.getByRole('button', { name: 'New Quotation', exact: true }).first();
    this.kanbanView = page.locator('.o_kanban_view');
    this.listView = page.locator('.o_list_view');
    this.pivotView = page.locator('.o_pivot_view');
    this.graphView = page.locator('.o_graph_view');
    this.lostRibbon = page.locator('.ribbon', { hasText: /Lost/i });
    this.wonRibbon = page.locator('.ribbon', { hasText: /Won/i });
  }

  async open(route = '/odoo/crm'): Promise<void> {
    await this.page.goto(route, { waitUntil: 'domcontentloaded' });
    await waitOdooActionReady(this.page);
  }

  async openRecord(leadId: number): Promise<void> {
    await this.page.goto(`/odoo/crm/${leadId}`, { waitUntil: 'domcontentloaded' });
    await this.formSheet.waitFor({ state: 'visible', timeout: 15_000 });
  }

  async quickCreateOpportunity(payload: Pick<CrmLeadPayload, 'name' | 'expectedRevenue'> & { email?: string }): Promise<RpcMutationReceipt> {
    await this.newButton.waitFor({ state: 'visible', timeout: 10_000 });
    await this.newButton.click();
    await this.quickAddOpportunity.waitFor({ state: 'visible', timeout: 8_000 });
    await this.quickAddOpportunity.fill(payload.name);
    await this.quickAddRevenue.fill(String(payload.expectedRevenue));
    if (payload.email) {
      await this.quickAddEmail.fill(payload.email);
    }
    return captureMutationReceipt(
      this.page,
      { urlPattern: '/web/dataset/call_kw/crm.lead/web_save', method: 'POST', timeoutMs: 15_000 },
      () => this.quickAddSubmit.click()
    );
  }

  async attemptEmptyQuickCreate(): Promise<void> {
    await this.newButton.waitFor({ state: 'visible', timeout: 10_000 });
    await this.newButton.click();
    await this.quickAddOpportunity.waitFor({ state: 'visible', timeout: 8_000 });
    await this.quickAddOpportunity.fill('');
    await this.quickAddSubmit.click();
  }

  async updateProbability(probability: number): Promise<RpcMutationReceipt> {
    await this.probabilityInput.click();
    await this.probabilityInput.fill(String(probability));
    await this.probabilityInput.press('Tab');
    return captureMutationReceipt(
      this.page,
      { urlPattern: '/web/dataset/call_kw/crm.lead/web_save', method: 'POST', timeoutMs: 15_000 },
      () => saveOdooForm(this.page)
    );
  }

  async moveToStage(stageName: string): Promise<RpcMutationReceipt> {
    const stageBtn = this.page.locator('.o_statusbar_status button').filter({ hasText: new RegExp(`^\\s*${stageName}\\s*$`, 'i') }).first();
    await stageBtn.waitFor({ state: 'visible', timeout: 10_000 });
    return captureMutationReceipt(
      this.page,
      { urlPattern: '/web/dataset/call_kw/crm.lead/web_save', method: 'POST', timeoutMs: 15_000 },
      () => stageBtn.click()
    );
  }

  async markWon(): Promise<RpcMutationReceipt> {
    await this.wonButton.waitFor({ state: 'visible', timeout: 10_000 });
    return captureMutationReceipt(
      this.page,
      { urlPattern: '/web/dataset/call_button', method: 'POST', requestBodyMatch: 'action_set_won_rainbowman', timeoutMs: 15_000 },
      () => this.wonButton.click()
    );
  }

  async markLost(): Promise<void> {
    await this.lostButton.waitFor({ state: 'visible', timeout: 10_000 });
    await this.lostButton.click();
    await confirmOdooDialog(this.page, /Mark as Lost/i);
  }

  async restoreLost(): Promise<RpcMutationReceipt> {
    await this.restoreButton.waitFor({ state: 'visible', timeout: 10_000 });
    return captureMutationReceipt(
      this.page,
      { urlPattern: '/web/dataset/call_button', method: 'POST', timeoutMs: 15_000 },
      () => this.restoreButton.click()
    );
  }

  async setPriority(label: 'Medium' | 'High' | 'Very High'): Promise<RpcMutationReceipt> {
    const star = this.page.locator('.o_form_sheet .o_priority a, .o_form_sheet .o_priority [role="radio"]').filter({ hasText: label }).or(
      this.page.locator(`.o_form_sheet a[aria-label="${label}"], .o_form_sheet [title="${label}"]`)
    ).first();
    await star.waitFor({ state: 'visible', timeout: 8_000 });
    return captureMutationReceipt(
      this.page,
      { urlPattern: '/web/dataset/call_kw/crm.lead/web_save', method: 'POST', timeoutMs: 15_000 },
      () => star.click()
    );
  }

  async convertToQuotation(): Promise<void> {
    await this.newQuotationButton.waitFor({ state: 'visible', timeout: 10_000 });
    await this.newQuotationButton.click();
    await this.page.locator('.o_form_sheet div[name="order_line"]').waitFor({ state: 'visible', timeout: 15_000 });
  }

  get validationAlert(): Locator {
    return this.page.getByRole('alert').first();
  }

  get quotationPartnerInput(): Locator {
    return this.page.locator('div[name="partner_id"] input').first();
  }

  kanbanCard(name: string): Locator {
    return this.page.locator('.o_kanban_record', { hasText: name }).first();
  }

  async search(query: string): Promise<void> {
    await searchOdoo(this.page, query);
  }

  async switchView(view: 'kanban' | 'list' | 'pivot' | 'graph'): Promise<void> {
    await switchOdooView(this.page, view);
  }
}
