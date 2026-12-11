import { uniqueSuffix } from '@shared/unique';

export interface OdooCredentials {
  readonly login: string;
  readonly password: string;
}

function requireEnv(name: string): string {
  const val = process.env[name];
  if (!val) {
    throw new Error(`Missing required environment variable '${name}' in .env or CI secrets.`);
  }
  return val;
}

export class OdooAuthBuilder {
  static loginRoute(): string {
    return '/web/login';
  }

  static crmRoute(): string {
    return '/odoo/crm';
  }

  static admin(): OdooCredentials {
    return {
      login: process.env.ADMIN_USERNAME || 'admin',
      password: requireEnv('ADMIN_PASSWORD'),
    };
  }

  static salesperson(): OdooCredentials {
    return {
      login: process.env.TEST_USERNAME || 'salesperson@odoo.local',
      password: requireEnv('TEST_PASSWORD'),
    };
  }

  static invalidPassword(): OdooCredentials {
    return {
      login: OdooAuthBuilder.admin().login,
      password: `WrongPass!${uniqueSuffix()}`,
    };
  }

  static unknownUser(): OdooCredentials {
    return {
      login: `ghost_${uniqueSuffix()}@odoo.local`,
      password: `GhostPass!${uniqueSuffix()}`,
    };
  }

  static expectedLoginError(): string {
    return 'Wrong login/password';
  }
}
