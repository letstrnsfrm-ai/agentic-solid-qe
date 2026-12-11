import { uniqueSuffix } from '@shared/unique';

export interface SalesLinePayload {
  readonly productName: string;
  readonly quantity: number;
  readonly unitPrice: number;
}

export class SalesOrderBuilder {
  static route(): string {
    return '/odoo/sales';
  }

  static ordersRoute(): string {
    return '/odoo/orders';
  }

  static singleLine(productName = 'Enterprise SaaS License', quantity = 2, unitPrice = 1200): SalesLinePayload {
    return { productName, quantity, unitPrice };
  }

  static multiLines(): SalesLinePayload[] {
    return [
      { productName: 'Enterprise SaaS License', quantity: 2, unitPrice: 1200 },
      { productName: 'Implementation Services', quantity: 4, unitPrice: 250 },
    ];
  }

  static customerNote(): string {
    return `Net-30 enterprise SLA terms ${uniqueSuffix()}`;
  }

  static logNote(): string {
    return `Sales review approved ${uniqueSuffix()}`;
  }
}
