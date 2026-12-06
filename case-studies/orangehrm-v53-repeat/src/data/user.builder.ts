export interface UserPersona {
  readonly role: 'standard' | 'admin' | 'unauthenticated' | string;
  readonly username: string;
  readonly password: string;
  readonly expectedErrorBanner?: string;
}

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Missing required environment variable: ${name}. Set it in .env or CI secrets.`);
  }
  return value;
}

/**
 * Typed Data Builder (DIP) centralizing persona credentials and expected validation messages.
 * Specs must reference UserBuilder methods rather than hardcoding magic strings.
 *
 * The Admin persona is the shared OrangeHRM public-demo account (public
 * credentials, kept in the local .env only — never in specs or reports).
 */
export class UserBuilder {
  static standardUser(): UserPersona {
    return {
      role: 'standard',
      username: process.env.TEST_USERNAME ?? 'test.user@example.com',
      password: requireEnv('TEST_PASSWORD'),
    };
  }

  static adminUser(): UserPersona {
    return {
      role: 'admin',
      username: requireEnv('TEST_USERNAME'),
      password: requireEnv('TEST_PASSWORD'),
    };
  }

  /** A valid throwaway password for Add User validation tests (never submitted to create a user). */
  static newUserPassword(): string {
    return 'TestPass123?';
  }
}
