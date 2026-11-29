/**
 * Typed Data Builder (DIP) synthesized from Session Tape 'orangehrm-login-invalid'.
 */
export class OrangehrmLoginInvalidDataBuilder {
  static invalid() {
    return {
      role: "invalid",
      username: "Admin",
      password: process.env.TEST_INVALID_PASSWORD ?? 'invalid-test-credential',
      expectedMessage: "Invalid credentials",
    };
  }
}
