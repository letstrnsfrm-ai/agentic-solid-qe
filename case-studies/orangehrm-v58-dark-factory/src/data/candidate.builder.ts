import { uniqueSuffix } from '@shared/unique';

export interface CandidateData {
  readonly firstName: string;
  readonly middleName: string;
  readonly lastName: string;
  readonly email: string;
  readonly fullName: string;
}

/** Unique-per-run candidate data for the shared demo. */
export class CandidateBuilder {
  static uniqueCandidate(): CandidateData {
    const suffix = uniqueSuffix();
    const firstName = `Cand${suffix}`;
    const middleName = 'Case';
    const lastName = `Study${suffix}`;
    return {
      firstName,
      middleName,
      lastName,
      email: `cand.${suffix}@example.org`,
      fullName: `${firstName} ${middleName} ${lastName}`,
    };
  }
}
