import type { StateSeederContract } from '@contracts/state-seeder.contract';
import type { AppApiClient } from '@shared/api/app-api.client';

export interface LiveEmployeeHandle {
  readonly empNumber: number;
  readonly employeeId: string;
  readonly firstName: string;
  readonly middleName: string;
  readonly lastName: string;
  readonly fullName: string;
  readonly jobTitle?: string;
}

interface OrangeHrmListResponse<T> {
  readonly data?: readonly T[];
}

interface PimEmployeeDto {
  readonly empNumber: number;
  readonly employeeId?: string;
  readonly firstName?: string;
  readonly middleName?: string;
  readonly lastName?: string;
  readonly jobTitle?: { readonly title?: string } | null;
}

/**
 * Dynamic OrangeHRM State Seeder (LSP — zero expect() calls).
 * Reads live employee/directory records via the OrangeHRM REST API so specs never
 * hardcode volatile shared-demo names (e.g. "John Mike Doe" or "Amelia Brown").
 */
export class OrangeHrmSeeder implements StateSeederContract<{ endpoint?: string }, LiveEmployeeHandle> {
  constructor(private readonly api: AppApiClient) {}

  async seed(input?: { endpoint?: string }): Promise<LiveEmployeeHandle> {
    const endpoint = input?.endpoint ?? '/web/index.php/api/v2/pim/employees?limit=5';
    const res = await this.api.getJson<OrangeHrmListResponse<PimEmployeeDto>>(endpoint);
    const first = res.ok && Array.isArray(res.body?.data) ? res.body.data[0] : undefined;
    if (!first) {
      return {
        empNumber: 0,
        employeeId: '',
        firstName: '',
        middleName: '',
        lastName: '',
        fullName: '',
      };
    }
    const firstName = (first.firstName ?? '').trim();
    const middleName = (first.middleName ?? '').trim();
    const lastName = (first.lastName ?? '').trim();
    const fullName = [firstName, middleName, lastName].filter(Boolean).join(' ');
    return {
      empNumber: first.empNumber,
      employeeId: (first.employeeId ?? '').trim(),
      firstName,
      middleName,
      lastName,
      fullName,
      jobTitle: first.jobTitle?.title?.trim(),
    };
  }

  async readLiveDirectoryEmployee(): Promise<LiveEmployeeHandle> {
    return this.seed({ endpoint: '/web/index.php/api/v2/directory/employees?limit=5' });
  }
}
