import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import type { ApiTokenRecord } from './api-token.js';

export const API_TOKEN_STORE = Symbol('ApiTokenStore');

/**
 * Storage port for API tokens. The spike keeps tokens in a file until the database lands;
 * the Postgres adapter replaces it without touching callers.
 */
export interface ApiTokenStore {
  get(id: string): Promise<ApiTokenRecord | undefined>;
  list(): Promise<ApiTokenRecord[]>;
  put(record: ApiTokenRecord): Promise<void>;
}

export class InMemoryApiTokenStore implements ApiTokenStore {
  private readonly records = new Map<string, ApiTokenRecord>();

  async get(id: string): Promise<ApiTokenRecord | undefined> {
    const record = this.records.get(id);
    return record && { ...record };
  }

  async list(): Promise<ApiTokenRecord[]> {
    return [...this.records.values()].map((record) => ({ ...record }));
  }

  async put(record: ApiTokenRecord): Promise<void> {
    this.records.set(record.id, { ...record });
  }
}

/**
 * JSON file in the data volume. The file is read on every lookup, so a token revoked by the
 * `token` command in another process stops working on the next request without a restart.
 */
export class FileApiTokenStore implements ApiTokenStore {
  constructor(private readonly filePath: string) {}

  async get(id: string): Promise<ApiTokenRecord | undefined> {
    return (await this.list()).find((record) => record.id === id);
  }

  async list(): Promise<ApiTokenRecord[]> {
    try {
      const parsed: unknown = JSON.parse(await readFile(this.filePath, 'utf8'));
      return Array.isArray(parsed) ? (parsed as ApiTokenRecord[]) : [];
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
      throw error;
    }
  }

  async put(record: ApiTokenRecord): Promise<void> {
    const records = (await this.list()).filter(
      (existing) => existing.id !== record.id,
    );
    records.push(record);
    await mkdir(dirname(this.filePath), { recursive: true, mode: 0o700 });
    const tmp = `${this.filePath}.${process.pid}.tmp`;
    await writeFile(tmp, `${JSON.stringify(records, null, 2)}\n`, {
      mode: 0o600,
    });
    await rename(tmp, this.filePath);
  }
}
