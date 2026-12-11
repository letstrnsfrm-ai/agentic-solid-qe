import { uniqueSuffix } from '@shared/unique';

export interface ContactPayload {
  readonly name: string;
  readonly email: string;
  readonly phone: string;
  readonly city: string;
  readonly companyType: 'person' | 'company';
}

export class ContactBuilder {
  static route(): string {
    return '/odoo/contacts';
  }

  static individual(overrides: Partial<ContactPayload> = {}): ContactPayload {
    const id = uniqueSuffix();
    return {
      name: `QA Individual ${id}`,
      email: `ind.${id}@acme-qe.local`,
      phone: `+1-555-${id.slice(-4)}`,
      city: 'Austin',
      companyType: 'person',
      ...overrides,
    };
  }

  static company(overrides: Partial<ContactPayload> = {}): ContactPayload {
    const id = uniqueSuffix();
    return {
      name: `QA Corp ${id}`,
      email: `billing.${id}@acme-qe.local`,
      phone: `+1-800-${id.slice(-4)}`,
      city: 'Seattle',
      companyType: 'company',
      ...overrides,
    };
  }

  static updatedFields(): { email: string; phone: string; city: string } {
    const id = uniqueSuffix();
    return {
      email: `updated.${id}@acme-qe.local`,
      phone: `+1-415-${id.slice(-4)}`,
      city: 'San Francisco',
    };
  }
}
