import { uniqueSuffix } from '@shared/unique';

export interface ProjectPayload {
  readonly title: string;
  readonly description: string;
  readonly updatedTitle: string;
  readonly updatedDescription: string;
}

export class ProjectBuilder {
  static standard(prefix = 'Proj'): ProjectPayload {
    const tag = uniqueSuffix(prefix);
    return {
      title: `QE ${tag}`,
      description: `Automated project description for ${tag}`,
      updatedTitle: `QE ${tag} Renamed`,
      updatedDescription: `Updated description for ${tag}`,
    };
  }

  static emptyTitle(): { readonly title: string; readonly route: string } {
    return {
      title: '',
      route: '/projects/new',
    };
  }

  static routes(): {
    readonly list: string;
    readonly create: string;
    readonly projectPrefix: string;
    readonly unknownId: number;
  } {
    return {
      list: '/projects',
      create: '/projects/new',
      projectPrefix: '/projects/',
      unknownId: 999999,
    };
  }
}
