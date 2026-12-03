// SPDX-License-Identifier: AGPL-3.0-only
/** Process role (spec §4): one process runs everything, or the API and the worker run apart. */
export const ROLES = ['all', 'api', 'worker'] as const;
export type Role = (typeof ROLES)[number];

export interface QueueConfig {
  role: Role;
  /** Postgres connection string; never logged. */
  databaseUrl: string;
}

export const QUEUE_CONFIG = Symbol('QueueConfig');

export function parseRole(value: string | undefined): Role {
  const role = (value ?? 'all').trim() || 'all';
  if (!(ROLES as readonly string[]).includes(role)) {
    throw new Error(`ROLE must be one of ${ROLES.join(', ')}`);
  }
  return role as Role;
}

/** Whether this process runs job handlers and queue maintenance. */
export function runsWorker(role: Role): boolean {
  return role !== 'api';
}

/** `null` when no database is configured: the queue is then not started. */
export function queueConfigFromEnv(
  env: NodeJS.ProcessEnv = process.env,
): QueueConfig | null {
  const role = parseRole(env['ROLE']);
  const databaseUrl = env['DATABASE_URL']?.trim();
  if (!databaseUrl) {
    if (role === 'worker') {
      throw new Error('ROLE=worker requires DATABASE_URL');
    }
    return null;
  }
  return { role, databaseUrl };
}
