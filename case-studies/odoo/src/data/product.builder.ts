import { uniqueSuffix } from '@shared/unique';

export interface ProductPayload {
  readonly name: string;
  readonly defaultCode: string;
  readonly listPrice: number;
  readonly type: 'service' | 'consu';
}

export class ProductBuilder {
  static route(): string {
    return '/odoo/products';
  }

  static types(): { readonly service: 'service'; readonly consumable: 'consu' } {
    return { service: 'service', consumable: 'consu' };
  }

  static catalogDefaults(): { readonly saas: string; readonly impl: string; readonly support: string } {
    return {
      saas: 'Enterprise SaaS License',
      impl: 'Implementation Services',
      support: 'Annual Support Plan',
    };
  }

  static service(overrides: Partial<ProductPayload> = {}): ProductPayload {
    const id = uniqueSuffix();
    return {
      name: `QA Cloud Service ${id}`,
      defaultCode: `SVC-${id}`,
      listPrice: 950,
      type: 'service',
      ...overrides,
    };
  }

  static consumable(overrides: Partial<ProductPayload> = {}): ProductPayload {
    const id = uniqueSuffix();
    return {
      name: `QA Hardware Kit ${id}`,
      defaultCode: `HW-${id}`,
      listPrice: 320,
      type: 'consu',
      ...overrides,
    };
  }
}
