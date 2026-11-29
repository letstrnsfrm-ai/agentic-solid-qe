/**
 * Centralized OrangeHRM Domain Data Builder (DIP: zero hardcoded secrets, zero magic strings in specs).
 */
export class OrangeHrmDataBuilder {
  static authValidation() {
    return {
      requiredMessage: 'Required',
      invalidCredentialsMessage: 'Invalid credentials',
      resetPasswordHeading: 'Reset Password',
      resetSuccessHeading: 'Reset Password link sent successfully',
      loginHeading: 'Login',
      loginRouteRe: /\/web\/index\.php\/auth\/login/,
      resetRouteRe: /\/web\/index\.php\/auth\/requestPasswordResetCode/,
    };
  }

  static dashboardExpectations() {
    return {
      heading: 'Dashboard',
      quickLaunchActions: ['Assign Leave', 'Leave List', 'Timesheets', 'Apply Leave', 'My Leave', 'My Timesheet'],
      aboutModalTitle: 'About',
      sidebarSearchQuery: 'PIM',
      expectedModuleCount: 12,
    };
  }

  static pimExpectations() {
    return {
      listHeading: 'Employee Information',
      addHeading: 'Add Employee',
      requiredMessage: 'Required',
      recordsFoundRe: /Records? Found/,
    };
  }

  static apiContracts() {
    return {
      okStatus: 200,
      shortcutsKeys: ['leave.assign_leave', 'leave.leave_list', 'time.employee_timesheet'],
    };
  }
}
