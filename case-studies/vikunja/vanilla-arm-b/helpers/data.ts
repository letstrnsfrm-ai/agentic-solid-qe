import crypto from 'node:crypto';

export function unique(prefix = 'qa'): string {
  const short = crypto.randomBytes(3).toString('hex');
  return `${prefix}-${Date.now().toString(36)}-${short}`;
}

export function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value;
}

export function standardUser(): { username: string; password: string } {
  return {
    username: requireEnv('TEST_USERNAME'),
    password: requireEnv('TEST_PASSWORD'),
  };
}

export function colleagueUser(): { username: string; password: string } {
  return {
    username: requireEnv('ADMIN_USERNAME'),
    password: requireEnv('ADMIN_PASSWORD'),
  };
}

export function newRegistrationUser(): { username: string; email: string; password: string } {
  const slug = unique('qareg').replace(/[^a-z0-9]/gi, '').toLowerCase();
  return {
    username: slug,
    email: `${slug}@vikunja.local`,
    password: `Qe!${slug}9A`,
  };
}
