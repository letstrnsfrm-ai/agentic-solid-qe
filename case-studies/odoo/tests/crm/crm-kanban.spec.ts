import { test, expect } from '@fixtures/app.fixture';
import { CrmLeadBuilder } from '@data/crm-lead.builder';

test.describe('Odoo CRM Pipeline (crm.lead) Workflows & Views [@crm @regression]', () => {
  test.use({ storageState: '.auth/admin.json' });

  test('Quick-add opportunity from CRM Kanban with correlated web_save receipt @p0 @smoke', async ({ crmPipelinePage, odooAdminApi }) => {
    const lead = CrmLeadBuilder.opportunity();
    const createdIds: number[] = [];
    try {
      await test.step('Create opportunity via Kanban quick-add and verify card + DB parity', async () => {
        await crmPipelinePage.open(CrmLeadBuilder.route());
        const receipt = await crmPipelinePage.quickCreateOpportunity(lead);
        expect(receipt.ok).toBe(true);
        expect(receipt.protocolOk).toBe(true);
        await expect(crmPipelinePage.kanbanCard(lead.name)).toBeVisible();

        const rows = await odooAdminApi.searchRead<{ id: number; expected_revenue: number }>('crm.lead', [['name', '=', lead.name]], ['id', 'expected_revenue']);
        expect(rows.length).toBe(1);
        expect(rows[0].expected_revenue).toBe(lead.expectedRevenue);
        createdIds.push(rows[0].id);
      });
    } finally {
      await odooAdminApi.safeCleanup('crm.lead', createdIds);
    }
  });

  test('Quick-add opportunity persists email and revenue fields @p1', async ({ crmPipelinePage, odooAdminApi }) => {
    const lead = CrmLeadBuilder.opportunity({ expectedRevenue: 82500 });
    const createdIds: number[] = [];
    try {
      await test.step('Quick-add with email and verify backend values', async () => {
        await crmPipelinePage.open(CrmLeadBuilder.route());
        const receipt = await crmPipelinePage.quickCreateOpportunity({
          name: lead.name,
          expectedRevenue: lead.expectedRevenue,
          email: lead.email,
        });
        expect(receipt.ok).toBe(true);
        const rows = await odooAdminApi.searchRead<{ id: number; email_from: string; expected_revenue: number }>(
          'crm.lead',
          [['name', '=', lead.name]],
          ['id', 'email_from', 'expected_revenue']
        );
        expect(rows.length).toBe(1);
        expect(rows[0].email_from).toBe(lead.email);
        expect(rows[0].expected_revenue).toBe(82500);
        createdIds.push(rows[0].id);
      });
    } finally {
      await odooAdminApi.safeCleanup('crm.lead', createdIds);
    }
  });

  test('Empty opportunity title is blocked on Kanban quick-add @p1', async ({ crmPipelinePage }) => {
    await test.step('Attempt quick-add with empty title and confirm validation error', async () => {
      await crmPipelinePage.open(CrmLeadBuilder.route());
      await crmPipelinePage.attemptEmptyQuickCreate();
      await expect(crmPipelinePage.validationAlert).toBeVisible();
    });
  });

  test('Edit opportunity probability on full form and verify reload persistence @p1', async ({ crmPipelinePage, odooAdminApi, page }) => {
    const lead = CrmLeadBuilder.opportunity({ probability: 75 });
    const leadId = await odooAdminApi.create('crm.lead', { name: lead.name, type: 'opportunity', expected_revenue: lead.expectedRevenue });
    try {
      await test.step('Open opportunity form, update probability, reload, and verify', async () => {
        await crmPipelinePage.openRecord(leadId);
        const receipt = await crmPipelinePage.updateProbability(75);
        expect(receipt.ok).toBe(true);
        await page.reload({ waitUntil: 'domcontentloaded' });
        await crmPipelinePage.formSheet.waitFor({ state: 'visible' });
        await expect(crmPipelinePage.probabilityInput).toHaveValue(/75/);
      });
    } finally {
      await odooAdminApi.safeCleanup('crm.lead', [leadId]);
    }
  });

  test('Advance opportunity stage from New to Qualified @p0', async ({ crmPipelinePage, odooAdminApi }) => {
    const lead = CrmLeadBuilder.opportunity();
    const stages = CrmLeadBuilder.stages();
    const leadId = await odooAdminApi.create('crm.lead', { name: lead.name, type: 'opportunity', stage_id: 1 });
    try {
      await test.step('Advance opportunity to Qualified stage and verify stage_id transition', async () => {
        await crmPipelinePage.openRecord(leadId);
        const receipt = await crmPipelinePage.moveToStage(stages.qualified);
        expect(receipt.ok).toBe(true);
        const rows = await odooAdminApi.searchRead<{ stage_id: [number, string] }>('crm.lead', [['id', '=', leadId]], ['stage_id']);
        expect(rows[0].stage_id[1]).toBe(stages.qualified);
      });
    } finally {
      await odooAdminApi.safeCleanup('crm.lead', [leadId]);
    }
  });

  test('Advance opportunity stage from Qualified to Proposition @p1', async ({ crmPipelinePage, odooAdminApi }) => {
    const lead = CrmLeadBuilder.opportunity();
    const stages = CrmLeadBuilder.stages();
    const leadId = await odooAdminApi.create('crm.lead', { name: lead.name, type: 'opportunity', stage_id: 2 });
    try {
      await test.step('Advance opportunity to Proposition stage and verify backend stage', async () => {
        await crmPipelinePage.openRecord(leadId);
        const receipt = await crmPipelinePage.moveToStage(stages.proposition);
        expect(receipt.ok).toBe(true);
        const rows = await odooAdminApi.searchRead<{ stage_id: [number, string] }>('crm.lead', [['id', '=', leadId]], ['stage_id']);
        expect(rows[0].stage_id[1]).toBe(stages.proposition);
      });
    } finally {
      await odooAdminApi.safeCleanup('crm.lead', [leadId]);
    }
  });

  test('Mark opportunity Won updates stage to Won and probability to 100% @p0', async ({ crmPipelinePage, odooAdminApi }) => {
    const lead = CrmLeadBuilder.opportunity();
    const stages = CrmLeadBuilder.stages();
    const leadId = await odooAdminApi.create('crm.lead', { name: lead.name, type: 'opportunity', stage_id: 3 });
    try {
      await test.step('Mark opportunity Won and verify Won ribbon + 100% probability', async () => {
        await crmPipelinePage.openRecord(leadId);
        const receipt = await crmPipelinePage.markWon();
        expect(receipt.ok).toBe(true);
        await expect(crmPipelinePage.wonRibbon).toBeVisible();
        const rows = await odooAdminApi.searchRead<{ stage_id: [number, string]; probability: number }>(
          'crm.lead',
          [['id', '=', leadId]],
          ['stage_id', 'probability']
        );
        expect(rows[0].stage_id[1]).toBe(stages.won);
        expect(rows[0].probability).toBe(100);
      });
    } finally {
      await odooAdminApi.safeCleanup('crm.lead', [leadId]);
    }
  });

});
