import { uniqueSuffix } from '@shared/unique';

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
 * Typed Data Builder (DIP) centralizing persona credentials and synthetic user data.
 * Specs must reference UserBuilder methods rather than hardcoding magic strings.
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
      username: process.env.ADMIN_USERNAME ?? process.env.TEST_USERNAME ?? 'admin@example.com',
      password: process.env.ADMIN_PASSWORD ?? requireEnv('TEST_PASSWORD'),
    };
  }

  static newUserPassword(): string {
    return `Qe!${uniqueSuffix()}9A`;
  }
}
