import { uniqueSuffix } from '@shared/unique';

export interface CandidateData {
  readonly firstName: string;
  readonly lastName: string;
  readonly email: string;
  readonly keywords: string;
}

/**
 * Recruitment Candidate Data Builder (DIP). Unique per test so candidates
 * never collide on the shared demo.
 */
export class CandidateBuilder {
  static newCandidate(): CandidateData {
    const suffix = uniqueSuffix();
    return {
      firstName: `Cand${suffix}`,
      lastName: `Rec${suffix}`,
      email: `cand.${suffix}@example.com`,
      keywords: `qa-automation-${suffix}`,
    };
  }
}
