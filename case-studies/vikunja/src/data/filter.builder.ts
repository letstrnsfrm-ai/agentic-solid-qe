import { uniqueSuffix } from '@shared/unique';

export interface FilterPayload {
  readonly title: string;
  readonly updatedTitle: string;
  readonly query: string;
  readonly updatedQuery: string;
}

export class FilterBuilder {
  static standard(prefix = 'Flt'): FilterPayload {
    const tag = uniqueSuffix(prefix);
    return {
      title: `QE Filter ${tag}`,
      updatedTitle: `QE Filter ${tag} Updated`,
      query: 'done = false',
      updatedQuery: 'priority >= 3',
    };
  }

  static defaultFilter(): { readonly title: string } {
    return { title: 'My Open Tasks' };
  }

  static emptyTitle(): { readonly title: string; readonly route: string } {
    return { title: '', route: '/filters/new' };
  }
}
