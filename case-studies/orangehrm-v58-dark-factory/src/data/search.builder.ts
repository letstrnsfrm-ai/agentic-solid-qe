import { uniqueSuffix } from '@shared/unique';

/** Search terms guaranteed not to match live demo data. */
export class SearchBuilder {
  static noMatchTerm(): string {
    return `ZzNoMatch${uniqueSuffix()}`;
  }

  static unknownUsername(): string {
    return `no.such.user.${uniqueSuffix()}`;
  }

  static wrongPassword(): string {
    return `Wrong!${uniqueSuffix()}9`;
  }
}
