/**
 * Wave 5 Domain Data Builder (DIP) for Admin Organization, Maintenance Gate, and Support.
 */
export class Wave5DataBuilder {
  static adminOrg() {
    return {
      generalInfoHeading: 'General Information',
      locationsHeading: 'Locations',
      structureHeading: 'Organization Structure',
      skillsHeading: 'Skills',
      educationHeading: 'Education',
    };
  }

  static maintenance() {
    return {
      gateHeading: 'Administrator Access',
      requiredMessage: 'Required',
      invalidPasswordError: 'Invalid credentials',
      invalidPasswordSentinel: process.env.TEST_INVALID_PASSWORD ?? 'invalid-test-credential',
      supportHeading: 'Getting Started with OrangeHRM',
      dashboardRouteRe: /\/web\/index\.php\/dashboard\/index/,
      loginRouteRe: /\/web\/index\.php\/auth\/login/,
    };
  }
}
