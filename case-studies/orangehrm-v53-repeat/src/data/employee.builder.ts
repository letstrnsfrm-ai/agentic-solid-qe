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
 *
 * Note (5 Dec 2026): the v1 seed employee Amelia Brown (id 01715) is gone
 * from the demo — the seed-employee concept is dropped. Search tests
 * create their own employee first, then search for it.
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
}
