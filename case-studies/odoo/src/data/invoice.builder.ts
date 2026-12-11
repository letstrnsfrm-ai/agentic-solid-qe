import { uniqueSuffix } from '@shared/unique';

export interface InvoiceLinePayload {
  readonly productName: string;
  readonly quantity: number;
  readonly unitPrice: number;
}

export class InvoiceBuilder {
  static route(): string {
    return '/odoo/customer-invoices';
  }

  static creditNotesRoute(): string {
    return '/odoo/credit-notes';
  }

  static standardLine(productName = 'Enterprise SaaS License', quantity = 1, unitPrice = 1200): InvoiceLinePayload {
    return { productName, quantity, unitPrice };
  }

  static creditNoteReason(): string {
    return `Contract adjustment ${uniqueSuffix()}`;
  }

  static logNote(): string {
    return `Finance audit verified ${uniqueSuffix()}`;
  }
}
