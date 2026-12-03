// SPDX-License-Identifier: AGPL-3.0-only
import { join, resolve } from 'node:path';
import { migrationConfigFromEnv, migrationSteps } from './migrations.js';

describe('migrationConfigFromEnv', () => {
  it('is null without DATABASE_URL: nothing to migrate', () => {
    expect(migrationConfigFromEnv({})).toBeNull();
    expect(migrationConfigFromEnv({ DATABASE_URL: '  ' })).toBeNull();
  });

  it('defaults: backup on into $VECTORA_DATA_DIR/backups, 10 min lock, 5 min api wait', () => {
    expect(
      migrationConfigFromEnv({
        DATABASE_URL: 'postgres://u:p@h/db',
        VECTORA_DATA_DIR: '/data',
      }),
    ).toEqual({
      databaseUrl: 'postgres://u:p@h/db',
      backupDir: join(resolve('/data'), 'backups'),
      backup: true,
      lockTimeoutMs: 600_000,
      waitMs: 300_000,
    });
  });

  it('treats empty values as unset: compose passes blank lines of deploy/.env through', () => {
    expect(
      migrationConfigFromEnv({
        DATABASE_URL: 'postgres://h/db',
        VECTORA_MIGRATE_BACKUP: '',
        VECTORA_MIGRATE_LOCK_TIMEOUT: '',
        VECTORA_MIGRATE_WAIT: ' ',
      }),
    ).toMatchObject({ backup: true, lockTimeoutMs: 600_000, waitMs: 300_000 });
  });

  it('reads overrides and rejects nonsense', () => {
    expect(
      migrationConfigFromEnv({
        DATABASE_URL: 'postgres://h/db',
        VECTORA_MIGRATE_BACKUP: 'OFF',
        VECTORA_MIGRATE_LOCK_TIMEOUT: '30',
        VECTORA_MIGRATE_WAIT: '1.5',
      }),
    ).toMatchObject({ backup: false, lockTimeoutMs: 30_000, waitMs: 1_500 });
    expect(() =>
      migrationConfigFromEnv({
        DATABASE_URL: 'postgres://h/db',
        VECTORA_MIGRATE_BACKUP: 'maybe',
      }),
    ).toThrow('VECTORA_MIGRATE_BACKUP must be on or off');
    expect(() =>
      migrationConfigFromEnv({
        DATABASE_URL: 'postgres://h/db',
        VECTORA_MIGRATE_WAIT: '0',
      }),
    ).toThrow('VECTORA_MIGRATE_WAIT must be a positive number of seconds');
  });
});

describe('migrationSteps', () => {
  it('migrates the Drizzle schema first, then pg-boss', () => {
    expect(migrationSteps().map((s) => s.name)).toEqual(['schema', 'pgboss']);
  });
});
