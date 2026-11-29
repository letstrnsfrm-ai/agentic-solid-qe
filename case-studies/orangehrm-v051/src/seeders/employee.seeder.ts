import type { StateSeederContract } from '@contracts/state-seeder.contract';
import type { CreateEmployeePayload, OrangeHrmApiClient, PimEmployeeRecord } from '@api/orangehrm.api';

export interface SeededEmployeeHandle {
  readonly empNumber: number;
  readonly employeeId: string;
  readonly firstName: string;
  readonly lastName: string;
  readonly fullName: string;
}

/**
 * Composable PIM Employee State Seeder (LSP: implements StateSeederContract, zero expect()).
 * Tracks created employees and deletes them in teardown so tests never pollute shared demo state.
 */
export class EmployeeSeeder implements StateSeederContract<Partial<CreateEmployeePayload>, SeededEmployeeHandle> {
  private readonly createdEmpNumbers: number[] = [];

  constructor(private readonly api: OrangeHrmApiClient) {}

  async seed(overrides: Partial<CreateEmployeePayload> = {}): Promise<SeededEmployeeHandle> {
    const suffix = `${Date.now().toString().slice(-5)}${Math.floor(Math.random() * 90 + 10)}`;
    const payload: CreateEmployeePayload = {
      firstName: overrides.firstName ?? `QE${suffix}`,
      middleName: overrides.middleName ?? '',
      lastName: overrides.lastName ?? 'Seeder',
      employeeId: overrides.employeeId ?? `Q${suffix}`,
    };
    const res = await this.api.createEmployee(payload);
    const created: PimEmployeeRecord | undefined = res.body?.data;
    if (!res.ok || !created?.empNumber) {
      throw new Error(`EmployeeSeeder failed (HTTP ${res.status}) for employeeId=${payload.employeeId}`);
    }
    this.createdEmpNumbers.push(created.empNumber);
    return {
      empNumber: created.empNumber,
      employeeId: created.employeeId,
      firstName: created.firstName,
      lastName: created.lastName,
      fullName: `${created.firstName} ${created.lastName}`,
    };
  }

  async teardown(): Promise<void> {
    if (this.createdEmpNumbers.length === 0) return;
    const ids = [...this.createdEmpNumbers];
    this.createdEmpNumbers.length = 0;
    await this.api.deleteEmployees(ids).catch(() => undefined);
  }
}
