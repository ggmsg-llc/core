// SPDX-License-Identifier: AGPL-3.0-only
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { ApiTokenScope } from '@vectora-os/contracts';
import {
  API_TOKEN_MAX_TTL_DAYS,
  type ApiTokenRecord,
  DAY_MS,
} from './api-token.js';

export const API_TOKEN_STORE = Symbol('ApiTokenStore');

const isString = (value: unknown): value is string => typeof value === 'string';
const isDate = (value: unknown): value is string =>
  isString(value) && !Number.isNaN(Date.parse(value));

/** VX-ADR-22: a record without an expiry, or living longer than the maximum TTL, is not trusted. */
function hasAllowedLifetime(createdAt: unknown, expiresAt: unknown): boolean {
  if (!isDate(createdAt) || !isDate(expiresAt)) return false;
  const lifetime = Date.parse(expiresAt) - Date.parse(createdAt);
  return lifetime > 0 && lifetime <= API_TOKEN_MAX_TTL_DAYS * DAY_MS;
}

/** Shape and value check of a stored record; a token with a broken record must not authenticate. */
export function isApiTokenRecord(value: unknown): value is ApiTokenRecord {
  if (typeof value !== 'object' || value === null) return false;
  const r = value as Record<string, unknown>;
  return (
    isString(r['id']) &&
    /^[0-9a-f]{16}$/.test(r['id']) &&
    isString(r['name']) &&
    isString(r['secretHash']) &&
    /^[0-9a-f]{64}$/.test(r['secretHash']) &&
    Array.isArray(r['scopes']) &&
    r['scopes'].length > 0 &&
    r['scopes'].every((scope) => ApiTokenScope.safeParse(scope).success) &&
    Array.isArray(r['projectIds']) &&
    r['projectIds'].length > 0 &&
    r['projectIds'].every(isString) &&
    hasAllowedLifetime(r['createdAt'], r['expiresAt']) &&
    (r['revokedAt'] === null || isDate(r['revokedAt']))
  );
}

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
      // A hand-edited or corrupted record is skipped (its token stops working) instead of being trusted.
      return Array.isArray(parsed) ? parsed.filter(isApiTokenRecord) : [];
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
