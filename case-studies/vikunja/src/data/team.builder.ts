import { uniqueSuffix } from '@shared/unique';

export interface TeamPayload {
  readonly name: string;
  readonly updatedName: string;
  readonly description: string;
}

export class TeamBuilder {
  static standard(prefix = 'Team'): TeamPayload {
    const tag = uniqueSuffix(prefix);
    return {
      name: `QE-${tag}`,
      updatedName: `QE-${tag}-Edited`,
      description: `Team notes for ${tag}`,
    };
  }

  static emptyName(): { readonly name: string; readonly route: string } {
    return { name: '', route: '/teams/new' };
  }
}
