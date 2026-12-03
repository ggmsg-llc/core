// SPDX-License-Identifier: AGPL-3.0-only
import { Logger } from '@nestjs/common';
import {
  drizzleStep,
  MIGRATIONS_FOLDER,
  type MigrationLogger,
  type MigrationReport,
  type MigrationStep,
  PgDumpBackup,
  runMigrations,
  waitForSchema,
} from '@vectora-os/db';
import { join } from 'node:path';
import { dataDir } from '../data-dir.js';
import { pgBossStep } from '../queue/queue.migrations.js';
import type { Role } from '../queue/queue.config.js';

export interface MigrationConfig {
  /** Never logged. */
  databaseUrl: string;
  /** `$VECTORA_DATA_DIR/backups`. */
  backupDir: string;
  /** `VECTORA_MIGRATE_BACKUP=off` turns the pre-migration dump off. */
  backup: boolean;
  lockTimeoutMs: number;
  /** ROLE=api: how long to wait for a worker to migrate. */
  waitMs: number;
}

function seconds(
  env: NodeJS.ProcessEnv,
  name: string,
  fallback: number,
): number {
  const raw = env[name]?.trim();
  if (!raw) return fallback * 1000;
  const value = Number(raw);
  if (!Number.isFinite(value) || value <= 0) {
    throw new Error(`${name} must be a positive number of seconds`);
  }
  return value * 1000;
}

/** `null` when no database is configured: nothing to migrate (VX-ADR-23, open question 3). */
export function migrationConfigFromEnv(
  env: NodeJS.ProcessEnv = process.env,
): MigrationConfig | null {
  const databaseUrl = env['DATABASE_URL']?.trim();
  if (!databaseUrl) return null;
  const backup = (env['VECTORA_MIGRATE_BACKUP']?.trim() || 'on').toLowerCase();
  if (backup !== 'on' && backup !== 'off') {
    throw new Error('VECTORA_MIGRATE_BACKUP must be on or off');
  }
  return {
    databaseUrl,
    backupDir: join(dataDir(env), 'backups'),
    backup: backup === 'on',
    lockTimeoutMs: seconds(env, 'VECTORA_MIGRATE_LOCK_TIMEOUT', 600),
    waitMs: seconds(env, 'VECTORA_MIGRATE_WAIT', 300),
  };
}

/** Everything this build versions in Postgres, in the order it is migrated (VX-ADR-25, -26). */
export function migrationSteps(): MigrationStep[] {
  return [drizzleStep(MIGRATIONS_FOLDER), pgBossStep()];
}

export function nestMigrationLogger(): MigrationLogger {
  const logger = new Logger('Migrations');
  return {
    log: (message) => logger.log(message),
    warn: (message) => logger.warn(message),
  };
}

export function migrate(
  config: MigrationConfig,
  logger: MigrationLogger = nestMigrationLogger(),
): Promise<MigrationReport> {
  return runMigrations({
    databaseUrl: config.databaseUrl,
    steps: migrationSteps(),
    backup: config.backup
      ? new PgDumpBackup({
          databaseUrl: config.databaseUrl,
          dir: config.backupDir,
          logger,
        })
      : null,
    lockTimeoutMs: config.lockTimeoutMs,
    logger,
  });
}

/**
 * Runs before the Nest context and pg-boss start (spec §8): ROLE=all and ROLE=worker migrate under
 * the advisory lock; ROLE=api only waits for the schema to match this build, so it needs no DDL
 * rights (VX-ADR-25, VX-ADR-26).
 */
export async function prepareDatabase(
  role: Role,
  config: MigrationConfig | null,
  logger: MigrationLogger = nestMigrationLogger(),
): Promise<void> {
  if (!config) return;
  if (role === 'api') {
    await waitForSchema({
      databaseUrl: config.databaseUrl,
      steps: migrationSteps(),
      timeoutMs: config.waitMs,
      logger,
    });
    return;
  }
  await migrate(config, logger);
}
