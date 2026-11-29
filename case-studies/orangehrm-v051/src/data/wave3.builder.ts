/**
 * Wave 3 Domain Data Builder (DIP) for Admin Lookups, Performance, Directory, Claim, and Buzz.
 */
export class Wave3DataBuilder {
  static adminLookups() {
    return {
      jobTitlesHeading: 'Job Titles',
      payGradesHeading: 'Pay Grades',
      employmentStatusHeading: 'Employment Status',
      jobCategoriesHeading: 'Job Categories',
      workShiftsHeading: 'Work Shifts',
      nationalitiesHeading: 'Nationalities',
    };
  }

  static performance() {
    return {
      topbarTitle: 'Performance',
      manageReviewsHeading: 'Employee Reviews',
      myReviewsHeading: 'My Reviews',
      employeeTrackersHeading: 'Employee Performance Trackers',
      kpisHeading: 'Key Performance Indicators for Job Title',
      trackersHeading: 'Performance Trackers',
    };
  }

  static directory() {
    return {
      topbarTitle: 'Directory',
      filterHeading: 'Directory',
      sampleHintQuery: 'Admin',
    };
  }

  static claim() {
    return {
      topbarTitle: 'Claim',
      employeeClaimsHeading: 'Employee Claims',
      submitClaimHeading: 'Create Claim Request',
      myClaimsHeading: 'My Claims',
      assignClaimHeading: 'Create Claim Request',
      eventsHeading: 'Events',
      requiredMessage: 'Required',
    };
  }

  static buzz() {
    return {
      topbarTitle: 'Buzz',
      sharePhotosTitle: 'Share Photos',
    };
  }
}
