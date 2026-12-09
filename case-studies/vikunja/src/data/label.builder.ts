import { uniqueSuffix } from '@shared/unique';

export interface LabelPayload {
  readonly title: string;
  readonly updatedTitle: string;
  readonly description: string;
  readonly hexColor: string;
}

export class LabelBuilder {
  static standard(prefix = 'Lbl'): LabelPayload {
    const tag = uniqueSuffix(prefix);
    return {
      title: `QE-${tag}`,
      updatedTitle: `QE-${tag}-Edited`,
      description: `Label notes for ${tag}`,
      hexColor: '2563eb',
    };
  }

  static emptyTitle(): { readonly title: string; readonly route: string } {
    return { title: '', route: '/labels' };
  }
}
