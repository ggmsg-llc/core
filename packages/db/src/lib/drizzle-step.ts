// SPDX-License-Identifier: AGPL-3.0-only
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type pg from 'pg';
import { MigrationMismatchError, SchemaDowngradeError } from './errors.js';
import type { MigrationStep, MigrationStepStatus } from './steps.js';

/** Drizzle's bookkeeping table (drizzle-orm 0.45 defaults). */
const MIGRATIONS_TABLE = 'drizzle.__drizzle_migrations';

export interface BundledMigration {
  tag: string;
  /** Journal `when`: Drizzle stores it as `created_at` and orders migrations by it. */
  when: number;
  hash: string;
}

interface Journal {
  entries: { tag: string; when: number }[];
}

/** The migrations shipped with this build, hashed the way drizzle-orm hashes them. */
export function readBundledMigrations(folder: string): BundledMigration[] {
  const journal = JSON.parse(
    readFileSync(join(folder, 'meta', '_journal.json'), 'utf8'),
  ) as Journal;
  const migrations = journal.entries.map((entry) => ({
    tag: entry.tag,
    when: entry.when,
    hash: createHash('sha256')
      .update(readFileSync(join(folder, `${entry.tag}.sql`), 'utf8'))
      .digest('hex'),
  }));
  let previous: BundledMigration | undefined;
  for (const migration of migrations) {
    if (previous && migration.when <= previous.when) {
      throw new Error(
        `migration journal is not ordered: ${migration.tag} is not newer than ${previous.tag}`,
      );
    }
    previous = migration;
  }
  return migrations;
}

/**
 * SQL migrations from `drizzle-kit generate` (VX-ADR-24). drizzle-orm applies everything newer
 * than the last applied migration in one transaction, but on its own it ignores a database that
 * is ahead of the build, an edited migration and a migration merged with an older timestamp.
 * `status` turns each of those into an error before anything is changed (VX-ADR-25).
 */
export function drizzleStep(folder: string): MigrationStep {
  const bundled = readBundledMigrations(folder);
  const latest = bundled.at(-1);
  if (!latest) throw new Error(`no migrations in ${folder}`);
  const byWhen = new Map(bundled.map((m) => [m.when, m]));

  async function applied(
    client: pg.ClientBase,
  ): Promise<{ hash: string; when: number }[]> {
    const exists = await client.query<{ name: string | null }>(
      `SELECT to_regclass('${MIGRATIONS_TABLE}')::text AS name`,
    );
    if (!exists.rows[0]?.name) return [];
    const { rows } = await client.query<{ hash: string; created_at: string }>(
      `SELECT hash, created_at FROM ${MIGRATIONS_TABLE} ORDER BY created_at`,
    );
    return rows.map((r) => ({ hash: r.hash, when: Number(r.created_at) }));
  }

  return {
    name: 'schema',

    async status(client): Promise<MigrationStepStatus> {
      const rows = await applied(client);
      for (const row of rows) {
        const known = byWhen.get(row.when);
        if (known && known.hash !== row.hash) {
          throw new MigrationMismatchError(
            `Migration ${known.tag} was changed after it had been applied to this database. ` +
              'Applied migrations must never be edited: restore the original file, or add a new migration.',
          );
        }
        if (!known) {
          const appliedAt = new Date(row.when).toISOString();
          if (row.when > latest.when) {
            throw new SchemaDowngradeError(
              `The database schema is newer than this Vectora build: it has a migration from ${appliedAt}, ` +
                `this build knows migrations up to ${latest.tag}. Downgrading is not supported. ` +
                'Start the newer Vectora image again, or restore the backup made before the upgrade ' +
                '(pre-migrate-*.dump in the backups folder of the data volume) into an empty database.',
            );
          }
          throw new MigrationMismatchError(
            `The database has a migration from ${appliedAt} that this build does not contain. ` +
              'The database was migrated by a different build; use that build or restore a backup.',
          );
        }
      }
      const last = rows.at(-1)?.when ?? -Infinity;
      const appliedWhens = new Set(rows.map((r) => r.when));
      // drizzle-orm applies only migrations newer than the last applied one: an older one that is
      // missing would be skipped silently forever.
      const skipped = bundled.find(
        (m) => m.when < last && !appliedWhens.has(m.when),
      );
      if (skipped) {
        throw new MigrationMismatchError(
          `Migration ${skipped.tag} is older than migrations already applied to this database and would never run. ` +
            'Regenerate it with a newer timestamp (drizzle-kit generate).',
        );
      }
      const current = byWhen.get(last)?.tag ?? null;
      return {
        step: 'schema',
        current,
        target: latest.tag,
        pending: last < latest.when,
      };
    },

    async apply(client): Promise<void> {
      await migrate(drizzle({ client: client as pg.Client }), {
        migrationsFolder: folder,
      });
    },
  };
}
