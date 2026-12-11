import { uniqueSuffix } from '@shared/unique';

export interface CrmLeadPayload {
  readonly name: string;
  readonly expectedRevenue: number;
  readonly email: string;
  readonly phone: string;
  readonly probability: number;
  readonly note: string;
}

export class CrmLeadBuilder {
  static route(): string {
    return '/odoo/crm';
  }

  static opportunity(overrides: Partial<CrmLeadPayload> = {}): CrmLeadPayload {
    const id = uniqueSuffix();
    return {
      name: `Enterprise Deal ${id}`,
      expectedRevenue: 45000,
      email: `deal.${id}@enterprise-qe.local`,
      phone: `+1-650-${id.slice(-4)}`,
      probability: 65,
      note: `Qualification note ${id}`,
      ...overrides,
    };
  }

  static stages(): { readonly new: string; readonly qualified: string; readonly proposition: string; readonly won: string } {
    return {
      new: 'New',
      qualified: 'Qualified',
      proposition: 'Proposition',
      won: 'Won',
    };
  }
}
