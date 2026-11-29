function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Missing required environment variable: ${name}. Set it in .env or CI secrets.`);
  }
  return value;
}

/**
 * Typed Data Builder (DIP) synthesized from Session Tape 'orangehrm-login-p0'.
 */
export class OrangehrmLoginP0DataBuilder {
  static standard() {
    return {
      role: "primary",
      username: "Admin",
      password: requireEnv('TEST_PASSWORD'),
      expectedMessage: "Dashboard",
    };
  }
}
