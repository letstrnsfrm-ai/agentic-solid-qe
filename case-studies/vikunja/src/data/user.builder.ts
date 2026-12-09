import { uniqueSuffix } from '@shared/unique';

export interface UserPersona {
  readonly role: 'standard' | 'admin' | 'unauthenticated' | string;
  readonly username: string;
  readonly password: string;
  readonly email?: string;
  readonly expectedErrorBanner?: string;
}

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Missing required environment variable: ${name}. Set it in .env or CI secrets.`);
  }
  return value;
}

export class UserBuilder {
  static standardUser(): UserPersona {
    return {
      role: 'standard',
      username: process.env.TEST_USERNAME ?? 'qaadmin',
      password: requireEnv('TEST_PASSWORD'),
    };
  }

  static adminUser(): UserPersona {
    return {
      role: 'admin',
      username: process.env.ADMIN_USERNAME ?? 'qacolleague',
      password: process.env.ADMIN_PASSWORD ?? requireEnv('TEST_PASSWORD'),
    };
  }

  static invalidPasswordUser(): UserPersona {
    return {
      role: 'unauthenticated',
      username: process.env.TEST_USERNAME ?? 'qaadmin',
      password: `WrongPass!${uniqueSuffix()}`,
      expectedErrorBanner: 'Wrong username or password',
    };
  }

  static emptyCredentials(): UserPersona {
    return {
      role: 'unauthenticated',
      username: '',
      password: '',
    };
  }

  static newRegistration(): UserPersona {
    const slug = uniqueSuffix('qareg').replace(/[^a-z0-9]/gi, '').toLowerCase();
    return {
      role: 'standard',
      username: slug,
      email: `${slug}@vikunja.local`,
      password: `Qe!${slug}9A`,
    };
  }

  static logoutUser(): UserPersona {
    return {
      role: 'standard',
      username: process.env.LOGOUT_USERNAME ?? 'qalogout',
      password: process.env.LOGOUT_PASSWORD ?? requireEnv('TEST_PASSWORD'),
    };
  }

  static newUserPassword(): string {
    return `Qe!${uniqueSuffix()}9A`;
  }
}
