import { uniqueSuffix } from '@shared/unique';

export interface EmployeeData {
  readonly firstName: string;
  readonly middleName: string;
  readonly lastName: string;
  readonly employeeId: string;
  readonly fullName: string;
}

/** Unique-per-run employee data so parallel creates never collide on the shared demo. */
export class EmployeeBuilder {
  static uniqueEmployee(): EmployeeData {
    const suffix = uniqueSuffix();
    const firstName = `Qa${suffix}`;
    const middleName = 'Case';
    const lastName = `Study${suffix}`;
    return {
      firstName,
      middleName,
      lastName,
      employeeId: `QE${suffix}`.slice(0, 10),
      fullName: `${firstName} ${middleName} ${lastName}`,
    };
  }
}
