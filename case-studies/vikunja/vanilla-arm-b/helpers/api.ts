import fs from 'node:fs';
import type { APIRequestContext } from '@playwright/test';

export interface ApiEnvelope<T = unknown> {
  status: number;
  ok: boolean;
  body: T;
}

export interface VikunjaProject {
  id: number;
  title: string;
  description?: string;
}

export interface VikunjaTask {
  id: number;
  project_id: number;
  title: string;
  priority?: number;
}

export interface VikunjaLabel {
  id: number;
  title: string;
  hex_color?: string;
}

export interface VikunjaFilter {
  id: number;
  title: string;
}

export interface VikunjaTeam {
  id: number;
  name: string;
  description?: string;
}

function readCachedToken(authFile: string): string {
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

export class VikunjaApi {
  private token = '';
  private readonly baseUrl: string;

  constructor(private readonly request: APIRequestContext, baseUrl = process.env.BASE_URL ?? 'http://127.0.0.1:3456') {
    this.baseUrl = baseUrl.replace(/\/$/, '');
  }

  private async send<T>(method: 'get' | 'post' | 'delete', endpoint: string, data?: unknown): Promise<ApiEnvelope<T>> {
    const res = await this.request[method](`${this.baseUrl}${endpoint}`, {
      headers: this.token ? { Authorization: `Bearer ${this.token}` } : {},
      ...(data !== undefined ? { data } : {}),
    });
    const raw = await res.text();
    let body: unknown = raw;
    try {
      body = raw ? JSON.parse(raw) : null;
    } catch {
      /* non-JSON response */
    }
    return { status: res.status(), ok: res.ok(), body: body as T };
  }

  async login(username: string, password: string): Promise<ApiEnvelope<{ token?: string }>> {
    const cachedPath =
      username === (process.env.TEST_USERNAME ?? 'qaadmin')
        ? '.auth/standard.json'
        : username === (process.env.ADMIN_USERNAME ?? 'qacolleague')
          ? '.auth/admin.json'
          : '';
    if (cachedPath) {
      const cached = readCachedToken(cachedPath);
      if (cached) {
        this.token = cached;
        return { status: 200, ok: true, body: { token: cached } };
      }
    }
    const env = await this.send<{ token?: string }>('post', '/api/v2/login', { username, password });
    if (env.ok && env.body?.token) this.token = env.body.token;
    return env;
  }

  createProject(title: string, description = ''): Promise<ApiEnvelope<VikunjaProject>> {
    return this.send<VikunjaProject>('post', '/api/v2/projects', { title, description });
  }

  getProject(projectId: number): Promise<ApiEnvelope<VikunjaProject>> {
    return this.send<VikunjaProject>('get', `/api/v2/projects/${projectId}`);
  }

  deleteProject(projectId: number): Promise<ApiEnvelope<unknown>> {
    return this.send('delete', `/api/v2/projects/${projectId}`);
  }

  createTask(projectId: number, title: string, extra: Record<string, unknown> = {}): Promise<ApiEnvelope<VikunjaTask>> {
    return this.send<VikunjaTask>('post', `/api/v2/projects/${projectId}/tasks`, { title, ...extra });
  }

  deleteTask(taskId: number): Promise<ApiEnvelope<unknown>> {
    return this.send('delete', `/api/v2/tasks/${taskId}`);
  }

  createLabel(title: string, hexColor = '1973ff'): Promise<ApiEnvelope<VikunjaLabel>> {
    return this.send<VikunjaLabel>('post', '/api/v2/labels', { title, hex_color: hexColor });
  }

  listLabels(): Promise<ApiEnvelope<{ items: VikunjaLabel[] }>> {
    return this.send<{ items: VikunjaLabel[] }>('get', '/api/v2/labels');
  }

  deleteLabel(labelId: number): Promise<ApiEnvelope<unknown>> {
    return this.send('delete', `/api/v2/labels/${labelId}`);
  }

  createFilter(title: string, filterQuery = 'done = false'): Promise<ApiEnvelope<VikunjaFilter>> {
    return this.send<VikunjaFilter>('post', '/api/v2/filters', { title, filters: { filter: filterQuery } });
  }

  deleteFilter(filterId: number): Promise<ApiEnvelope<unknown>> {
    return this.send('delete', `/api/v2/filters/${filterId}`);
  }

  createTeam(name: string, description = ''): Promise<ApiEnvelope<VikunjaTeam>> {
    return this.send<VikunjaTeam>('post', '/api/v2/teams', { name, description });
  }

  listTeams(): Promise<ApiEnvelope<{ items: VikunjaTeam[] }>> {
    return this.send<{ items: VikunjaTeam[] }>('get', '/api/v2/teams');
  }

  deleteTeam(teamId: number): Promise<ApiEnvelope<unknown>> {
    return this.send('delete', `/api/v2/teams/${teamId}`);
  }
}
