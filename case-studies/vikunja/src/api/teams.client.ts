import fs from 'node:fs';
import type { APIRequestContext } from '@playwright/test';
import type { ApiClientContract, ApiResponseEnvelope } from '@contracts/api-client.contract';

export interface VikunjaTeamMember {
  readonly id: number;
  readonly username: string;
  readonly name?: string;
  readonly admin?: boolean;
}

export interface VikunjaTeam {
  readonly id: number;
  readonly name: string;
  readonly description?: string;
  readonly is_public?: boolean;
  readonly members?: ReadonlyArray<VikunjaTeamMember>;
}

function readCachedStorageToken(authFile: string): string {
  try {
    if (!fs.existsSync(authFile)) return '';
    const parsed = JSON.parse(fs.readFileSync(authFile, 'utf8')) as {
      origins?: Array<{ localStorage?: Array<{ name: string; value: string }> }>;
    };
    return parsed.origins?.[0]?.localStorage?.find((kv) => kv.name === 'token')?.value ?? '';
  } catch {
    return '';
  }
}

export class TeamsApiClient implements ApiClientContract {
  readonly request: APIRequestContext;
  readonly baseUrl: string;
  private token = '';

  constructor(request: APIRequestContext, baseUrl = process.env.BASE_URL ?? 'http://localhost:3456') {
    this.request = request;
    this.baseUrl = baseUrl.replace(/\/$/, '');
  }

  private headers(): Record<string, string> {
    return this.token ? { Authorization: `Bearer ${this.token}` } : {};
  }

  private async send<T>(
    method: 'get' | 'post' | 'delete',
    endpoint: string,
    data?: unknown
  ): Promise<ApiResponseEnvelope<T>> {
    const res = await this.request[method](`${this.baseUrl}${endpoint}`, {
      headers: this.headers(),
      ...(data !== undefined ? { data } : {}),
    });
    const raw = await res.text();
    let body: unknown = raw;
    try {
      body = raw ? JSON.parse(raw) : null;
    } catch {
      /* non-JSON */
    }
    return { status: res.status(), ok: res.ok(), headers: res.headers(), body: body as T };
  }

  async login(username: string, password: string): Promise<ApiResponseEnvelope<{ token?: string }>> {
    const cachedPath =
      username === (process.env.TEST_USERNAME ?? 'qaadmin')
        ? '.auth/standard.json'
        : username === (process.env.ADMIN_USERNAME ?? 'qacolleague')
          ? '.auth/admin.json'
          : '';
    if (cachedPath) {
      const cached = readCachedStorageToken(cachedPath);
      if (cached) {
        this.token = cached;
        return { status: 200, ok: true, headers: {}, body: { token: cached } };
      }
    }
    const env = await this.send<{ token?: string }>('post', '/api/v2/login', { username, password });
    if (env.ok && env.body?.token) this.token = env.body.token;
    return env;
  }

  createTeam(name: string, description = ''): Promise<ApiResponseEnvelope<VikunjaTeam>> {
    return this.send<VikunjaTeam>('post', '/api/v2/teams', { name, description });
  }

  listTeams(): Promise<ApiResponseEnvelope<{ items: VikunjaTeam[] }>> {
    return this.send<{ items: VikunjaTeam[] }>('get', '/api/v2/teams');
  }

  getTeam(teamId: number): Promise<ApiResponseEnvelope<VikunjaTeam>> {
    return this.send<VikunjaTeam>('get', `/api/v2/teams/${teamId}`);
  }

  addMember(teamId: number, username: string, admin = false): Promise<ApiResponseEnvelope<VikunjaTeamMember>> {
    return this.send<VikunjaTeamMember>('post', `/api/v2/teams/${teamId}/members`, { username, admin });
  }

  removeMember(teamId: number, username: string): Promise<ApiResponseEnvelope<unknown>> {
    return this.send('delete', `/api/v2/teams/${teamId}/members/${encodeURIComponent(username)}`);
  }

  deleteTeam(teamId: number): Promise<ApiResponseEnvelope<unknown>> {
    return this.send('delete', `/api/v2/teams/${teamId}`);
  }
}
