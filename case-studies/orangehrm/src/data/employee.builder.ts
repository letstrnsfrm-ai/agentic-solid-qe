import { uniqueSuffix } from '@shared/unique';

export interface EmployeeData {
  readonly firstName: string;
  readonly middleName: string;
  readonly lastName: string;
  readonly employeeId: string;
}

/**
 * Employee Data Builder (DIP). Every employee gets unique names so parallel
 * and repeated runs never collide on the shared demo.
 */
export class EmployeeBuilder {
  static newEmployee(): EmployeeData {
    const suffix = uniqueSuffix();
    return {
      firstName: `Auto${suffix}`,
      middleName: 'Qa',
      lastName: `Emp${suffix}`,
      // The app rejects employee ids over 10 characters ("Should not
      // exceed 10 characters"), so the id is a 10-digit timestamp+random
      // value, not the 13-char suffix used for the names.
      employeeId: `${Date.now().toString().slice(-7)}${Math.floor(Math.random() * 900 + 100)}`,
    };
  }

  /**
   * A demo seed employee, present in both the morning dataset and the
   * restored one. Used by the read-only list/search tests so the seed
   * dependency lives in one place. (John Mike Doe, used before, vanished
   * in a demo reset; Chris Collins / id 5000 went with him.)
   */
  static seedEmployee(): EmployeeData {
    return { firstName: 'Amelia', middleName: '', lastName: 'Brown', employeeId: '01715' };
  }
}
