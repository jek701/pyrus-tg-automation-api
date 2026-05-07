import axios, { AxiosError, AxiosInstance } from 'axios';
import { z } from 'zod';
import { PyrusTask, PyrusTaskListResponse } from '../types/pyrus.types.js';
import { logger } from '../utils/logger.js';
import { safeErrorContext } from '../utils/safeError.js';
import { toPyrusDateTime } from '../utils/dates.js';

export interface PyrusClientConfig {
  apiBaseUrl: string;
  login: string;
  securityKey: string;
  taskListId: number | null;
}

const authResponseSchema = z.object({
  access_token: z.string().optional(),
  token: z.string().optional()
});

const taskListSchema = z
  .object({
    tasks: z.array(z.unknown()).default([]),
    task_groups: z
      .array(
        z
          .object({
            tasks: z.array(z.unknown()).default([])
          })
          .passthrough()
      )
      .default([]),
    cursor: z.string().optional(),
    has_more: z.boolean().optional()
  })
  .passthrough();

export class PyrusClient {
  private readonly http: AxiosInstance;
  private accessToken: string | null = null;
  private tokenExpiresAt = 0;

  constructor(private readonly config: PyrusClientConfig) {
    this.http = axios.create({
      baseURL: config.apiBaseUrl,
      timeout: 30_000
    });
  }

  async authenticate(): Promise<void> {
    const { data } = await this.http.post('/auth', {
      login: this.config.login,
      security_key: this.config.securityKey
    });
    const parsed = authResponseSchema.parse(data);
    this.accessToken = parsed.access_token ?? parsed.token ?? null;
    this.tokenExpiresAt = Date.now() + 50 * 60 * 1000;

    if (!this.accessToken) {
      throw new Error('Pyrus auth response did not include an access token');
    }
  }

  async fetchUpdatedTasks(input: {
    cursor?: string | null;
    modifiedBefore?: string | null;
    modifiedSince?: string | null;
    limit: number;
  }): Promise<PyrusTaskListResponse> {
    const params: Record<string, string | number> = { item_count: input.limit, group_item_count: input.limit };
    if (input.cursor) params.cursor = input.cursor;
    if (input.modifiedBefore && this.config.taskListId) params.modified_before = toPyrusDateTime(input.modifiedBefore);
    if (input.modifiedSince && this.config.taskListId) params.modified_after = toPyrusDateTime(input.modifiedSince);

    const url = this.config.taskListId ? `/lists/${this.config.taskListId}/tasks` : '/inbox';
    const data = await this.request<unknown>({ method: 'GET', url, params });
    const parsed = taskListSchema.parse(data);
    const groupedTasks = parsed.task_groups.flatMap((group) => group.tasks);
    return {
      tasks: [...parsed.tasks, ...groupedTasks].map((task) => task as PyrusTask),
      ...(parsed.cursor ? { cursor: parsed.cursor } : {}),
      hasMore: Boolean(parsed.has_more || parsed.cursor)
    };
  }

  async fetchTask(taskId: number): Promise<PyrusTask> {
    const data = await this.request<unknown>({ method: 'GET', url: `/tasks/${taskId}` });
    if (isRecord(data) && isRecord(data.task)) return data.task as unknown as PyrusTask;
    return data as PyrusTask;
  }

  private async request<T>(config: { method: 'GET' | 'POST'; url: string; params?: Record<string, string | number> }): Promise<T> {
    await this.ensureToken();
    try {
      const { data } = await this.http.request<T>({
        ...config,
        headers: { Authorization: `Bearer ${this.accessToken}` }
      });
      return data;
    } catch (error) {
      const axiosError = error as AxiosError;
      if (axiosError.response?.status === 401) {
        this.accessToken = null;
        await this.ensureToken();
        const { data } = await this.http.request<T>({
          ...config,
          headers: { Authorization: `Bearer ${this.accessToken}` }
        });
        return data;
      }
      logger.error({ err: safeErrorContext(axiosError), url: config.url }, 'Pyrus API request failed');
      throw error;
    }
  }

  private async ensureToken(): Promise<void> {
    if (this.accessToken && Date.now() < this.tokenExpiresAt) return;
    await this.authenticate();
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
