import { test, expect } from '@fixtures/app.fixture';
import { CrmLeadBuilder } from '@data/crm-lead.builder';
import { ContactBuilder } from '@data/contact.builder';

test.describe('Odoo CRM Pipeline (crm.lead) Workflows & Views [@crm @regression]', () => {
  test.use({ storageState: '.auth/admin.json' });

  test('Mark opportunity Lost via stacked modal sets active=false and Lost ribbon @p0', async ({ crmPipelinePage, odooAdminApi }) => {
    const lead = CrmLeadBuilder.opportunity();
    const leadId = await odooAdminApi.create('crm.lead', { name: lead.name, type: 'opportunity', stage_id: 2 });
    try {
      await test.step('Mark opportunity Lost via wizard modal and verify Lost ribbon', async () => {
        await crmPipelinePage.openRecord(leadId);
        await crmPipelinePage.markLost();
        await expect(crmPipelinePage.lostRibbon).toBeVisible();
        const rows = await odooAdminApi.searchRead<{ active: boolean }>('crm.lead', [['id', '=', leadId], ['active', '=', false]], ['active']);
        expect(rows.length).toBe(1);
        expect(rows[0].active).toBe(false);
      });
    } finally {
      await odooAdminApi.safeCleanup('crm.lead', [leadId]);
    }
  });

  test('Restore a Lost opportunity reactivates it in pipeline @p1', async ({ crmPipelinePage, odooAdminApi }) => {
    const lead = CrmLeadBuilder.opportunity();
    const leadId = await odooAdminApi.create('crm.lead', { name: lead.name, type: 'opportunity', active: false, probability: 0 });
    try {
      await test.step('Restore lost opportunity and verify active=true', async () => {
        await crmPipelinePage.openRecord(leadId);
        await expect(crmPipelinePage.lostRibbon).toBeVisible();
        const receipt = await crmPipelinePage.restoreLost();
        expect(receipt.ok).toBe(true);
        await expect(crmPipelinePage.lostRibbon).toBeHidden();
        const rows = await odooAdminApi.searchRead<{ active: boolean }>('crm.lead', [['id', '=', leadId]], ['active']);
        expect(rows[0].active).toBe(true);
      });
    } finally {
      await odooAdminApi.safeCleanup('crm.lead', [leadId]);
    }
  });

  test('Toggle opportunity priority star to High persists priority=2 @p2', async ({ crmPipelinePage, odooAdminApi }) => {
    const lead = CrmLeadBuilder.opportunity();
    const leadId = await odooAdminApi.create('crm.lead', { name: lead.name, type: 'opportunity' });
    try {
      await test.step('Elevate opportunity priority to High and verify backend priority', async () => {
        await crmPipelinePage.openRecord(leadId);
        const receipt = await crmPipelinePage.setPriority('High');
        expect(receipt.ok).toBe(true);
        const rows = await odooAdminApi.searchRead<{ priority: string }>('crm.lead', [['id', '=', leadId]], ['priority']);
        expect(rows[0].priority).toBe('2');
      });
    } finally {
      await odooAdminApi.safeCleanup('crm.lead', [leadId]);
    }
  });

  test('Convert CRM Opportunity to New Quotation opens prefilled Sales Order form @p0', async ({ crmPipelinePage, odooAdminApi }) => {
    const corp = ContactBuilder.company();
    const lead = CrmLeadBuilder.opportunity();
    const partnerId = await odooAdminApi.create('res.partner', { name: corp.name, is_company: true });
    const leadId = await odooAdminApi.create('crm.lead', { name: lead.name, type: 'opportunity', partner_id: partnerId });
    try {
      await test.step('Convert CRM opportunity into a new quotation and verify prefilled customer', async () => {
        await crmPipelinePage.openRecord(leadId);
        await crmPipelinePage.convertToQuotation();
        await expect(crmPipelinePage.quotationPartnerInput).toHaveValue(new RegExp(corp.name));
      });
    } finally {
      await odooAdminApi.safeCleanup('crm.lead', [leadId]);
      await odooAdminApi.safeCleanup('res.partner', [partnerId]);
    }
  });

  test('Switch CRM Pipeline across Kanban, List, Pivot, and Graph views @p1', async ({ crmPipelinePage }) => {
    await test.step('Navigate CRM views and assert each OWL view controller mounts cleanly', async () => {
      await crmPipelinePage.open(CrmLeadBuilder.route());
      await expect(crmPipelinePage.kanbanView).toBeVisible();
      await crmPipelinePage.switchView('list');
      await expect(crmPipelinePage.listView).toBeVisible();
      await crmPipelinePage.switchView('pivot');
      await expect(crmPipelinePage.pivotView).toBeVisible();
      await crmPipelinePage.switchView('graph');
      await expect(crmPipelinePage.graphView).toBeVisible();
    });
  });

  test('Search CRM Pipeline by opportunity name isolates matching card @p1', async ({ crmPipelinePage, odooAdminApi }) => {
    const lead = CrmLeadBuilder.opportunity();
    const leadId = await odooAdminApi.create('crm.lead', { name: lead.name, type: 'opportunity', expected_revenue: 19500 });
    try {
      await test.step('Search unique opportunity name in CRM Pipeline', async () => {
        await crmPipelinePage.open(CrmLeadBuilder.route());
        await crmPipelinePage.search(lead.name);
        await expect(crmPipelinePage.kanbanCard(lead.name)).toBeVisible();
      });
    } finally {
      await odooAdminApi.safeCleanup('crm.lead', [leadId]);
    }
  });

  test('crm.lead JSON-RPC CRUD & stage transition contract @api-contract', async ({ odooAdminApi }) => {
    const lead = CrmLeadBuilder.opportunity();
    const leadId = await odooAdminApi.create('crm.lead', {
      name: lead.name,
      type: 'opportunity',
      expected_revenue: lead.expectedRevenue,
      stage_id: 1,
    });
    try {
      await test.step('Verify create, stage update, and read parity via JSON-RPC', async () => {
        await odooAdminApi.write('crm.lead', [leadId], { stage_id: 3, probability: 80 });
        const rows = await odooAdminApi.searchRead<{ stage_id: [number, string]; probability: number }>(
          'crm.lead',
          [['id', '=', leadId]],
          ['stage_id', 'probability']
        );
        expect(rows[0].stage_id[0]).toBe(3);
        expect(rows[0].probability).toBe(80);
      });
    } finally {
      await odooAdminApi.safeCleanup('crm.lead', [leadId]);
    }
  });
});
