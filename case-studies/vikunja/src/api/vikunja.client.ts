import fs from 'node:fs';
import type { APIRequestContext } from '@playwright/test';
import type { ApiClientContract, ApiResponseEnvelope } from '@contracts/api-client.contract';

export interface VikunjaProject {
  readonly id: number;
  readonly title: string;
  readonly description?: string;
  readonly is_archived?: boolean;
  readonly is_favorite?: boolean;
  readonly views?: ReadonlyArray<{ readonly id: number; readonly title: string; readonly view_kind: string }>;
}

export interface VikunjaTask {
  readonly id: number;
  readonly project_id: number;
  readonly title: string;
  readonly description?: string;
  readonly done?: boolean;
  readonly priority?: number;
}

export interface VikunjaLabel {
  readonly id: number;
  readonly title: string;
  readonly hex_color?: string;
}

export interface VikunjaFilter {
  readonly id: number;
  readonly title: string;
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

export class VikunjaApiClient implements ApiClientContract {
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

  private async send<T>(method: 'get' | 'post' | 'delete', endpoint: string, data?: unknown): Promise<ApiResponseEnvelope<T>> {
    const res = await this.request[method](`${this.baseUrl}${endpoint}`, {
      headers: this.headers(),
      ...(data !== undefined ? { data } : {}),
    });
    const raw = await res.text();
    let body: unknown = raw;
    try { body = raw ? JSON.parse(raw) : null; } catch { /* non-JSON */ }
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

  createProject(title: string, description = ''): Promise<ApiResponseEnvelope<VikunjaProject>> {
    return this.send<VikunjaProject>('post', '/api/v2/projects', { title, description });
  }

  getProject(projectId: number): Promise<ApiResponseEnvelope<VikunjaProject>> {
    return this.send<VikunjaProject>('get', `/api/v2/projects/${projectId}`);
  }

  deleteProject(projectId: number): Promise<ApiResponseEnvelope<unknown>> {
    return this.send('delete', `/api/v2/projects/${projectId}`);
  }

  createTask(projectId: number, title: string, extra: Record<string, unknown> = {}): Promise<ApiResponseEnvelope<VikunjaTask>> {
    return this.send<VikunjaTask>('post', `/api/v2/projects/${projectId}/tasks`, { title, ...extra });
  }

  deleteTask(taskId: number): Promise<ApiResponseEnvelope<unknown>> {
    return this.send('delete', `/api/v2/tasks/${taskId}`);
  }

  createLabel(title: string, hexColor = '1973ff'): Promise<ApiResponseEnvelope<VikunjaLabel>> {
    return this.send<VikunjaLabel>('post', '/api/v2/labels', { title, hex_color: hexColor });
  }

  listLabels(): Promise<ApiResponseEnvelope<{ items: VikunjaLabel[] }>> {
    return this.send<{ items: VikunjaLabel[] }>('get', '/api/v2/labels');
  }

  deleteLabel(labelId: number): Promise<ApiResponseEnvelope<unknown>> {
    return this.send('delete', `/api/v2/labels/${labelId}`);
  }

  createFilter(title: string, filterQuery = 'done = false'): Promise<ApiResponseEnvelope<VikunjaFilter>> {
    return this.send<VikunjaFilter>('post', '/api/v2/filters', { title, filters: { filter: filterQuery } });
  }

  deleteFilter(filterId: number): Promise<ApiResponseEnvelope<unknown>> {
    return this.send('delete', `/api/v2/filters/${filterId}`);
  }
}
