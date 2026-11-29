/**
 * Wave 2 Domain Data Builder (DIP) covering Leave, Time, Recruitment, and My Info modules.
 */
export class Wave2DataBuilder {
  static leave() {
    return {
      topbarTitle: 'Leave',
      leaveListHeading: 'Leave List',
      myLeaveHeading: 'My Leave List',
      applyHeading: 'Apply Leave',
      assignHeading: 'Assign Leave',
      requiredMessage: 'Required',
      entitlementsItems: ['Add Entitlements', 'Employee Entitlements', 'My Entitlements'],
    };
  }

  static time() {
    return {
      topbarTitle: 'Time',
      selectEmployeeHeading: 'Select Employee',
      myTimesheetHeading: 'My Timesheet',
      myAttendanceHeading: 'My Attendance Records',
      customersHeading: 'Customers',
      projectsHeading: 'Projects',
      requiredMessage: 'Required',
    };
  }

  static recruitment() {
    return {
      topbarTitle: 'Recruitment',
      candidatesHeading: 'Candidates',
      vacanciesHeading: 'Vacancies',
      addCandidateHeading: 'Add Candidate',
      addVacancyHeading: 'Add Vacancy',
      requiredMessage: 'Required',
      sampleKeyword: 'Playwright',
    };
  }

  static myInfo() {
    return {
      topbarTitle: 'PIM',
      personalDetailsHeading: 'Personal Details',
      contactDetailsTab: 'Contact Details',
      emergencyContactsTab: 'Emergency Contacts',
      dependentsTab: 'Dependents',
      jobTab: 'Job',
      qualificationsTab: 'Qualifications',
      contactDetailsHeading: 'Contact Details',
      emergencyHeading: 'Assigned Emergency Contacts',
      dependentsHeading: 'Assigned Dependents',
      jobHeading: 'Job Details',
      qualificationsHeading: 'Qualifications',
    };
  }
}
