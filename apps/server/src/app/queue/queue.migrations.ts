// SPDX-License-Identifier: AGPL-3.0-only
import {
  type MigrationStep,
  type MigrationStepStatus,
  SchemaDowngradeError,
} from '@vectora-os/db';
import { createRequire } from 'node:module';
import { getConstructionPlans, getMigrationPlans } from 'pg-boss';

const require = createRequire(import.meta.url);

/** Schema version this pg-boss release expects (`pgboss.schema` in its package.json). */
export const PGBOSS_SCHEMA_VERSION: number = (
  require('pg-boss/package.json') as { pgboss: { schema: number } }
).pgboss.schema;

export const PGBOSS_SCHEMA = 'pgboss';

/**
 * The `pgboss` schema as a step of the shared migration runner (VX-ADR-26): created or upgraded
 * under the runner's advisory lock and after its backup, never by pg-boss at startup. pg-boss's
 * exported plans are self-contained transactions and run async index builds inline.
 */
export function pgBossStep(): MigrationStep {
  async function installed(
    client: Parameters<MigrationStep['status']>[0],
  ): Promise<number | null> {
    const { rows } = await client.query<{ name: string | null }>(
      `SELECT to_regclass('${PGBOSS_SCHEMA}.version')::text AS name`,
    );
    if (!rows[0]?.name) return null;
    const version = await client.query<{ version: string }>(
      `SELECT version FROM ${PGBOSS_SCHEMA}.version`,
    );
    const row = version.rows[0];
    return row ? Number(row.version) : null;
  }

  return {
    name: 'pgboss',

    async status(client): Promise<MigrationStepStatus> {
      const current = await installed(client);
      if (current !== null && current > PGBOSS_SCHEMA_VERSION) {
        throw new SchemaDowngradeError(
          `The job queue schema (pgboss) is at version ${current}, newer than this Vectora build ` +
            `supports (${PGBOSS_SCHEMA_VERSION}). Downgrading is not supported. Start the newer Vectora ` +
            'image again, or restore the backup made before the upgrade (pre-migrate-*.dump in the ' +
            'backups folder of the data volume) into an empty database.',
        );
      }
      return {
        step: 'pgboss',
        current: current === null ? null : String(current),
        target: String(PGBOSS_SCHEMA_VERSION),
        pending: current === null || current < PGBOSS_SCHEMA_VERSION,
      };
    },

    async apply(client): Promise<void> {
      const current = await installed(client);
      if (current === null) {
        await client.query(getConstructionPlans(PGBOSS_SCHEMA));
      } else if (current < PGBOSS_SCHEMA_VERSION) {
        const { rows: partitionTables } = await client.query<{
          tableName: string;
          policy: string;
        }>(
          `SELECT table_name AS "tableName", policy FROM ${PGBOSS_SCHEMA}.queue WHERE partition = true`,
        );
        const plan = splitMigrationPlan(
          getMigrationPlans(PGBOSS_SCHEMA, current, { partitionTables }),
        );
        await client.query(plan.transaction);
        // CREATE INDEX CONCURRENTLY cannot run in a transaction block, and a multi-statement
        // query is one: each build goes alone, after the version bump has committed. Known gap
        // (VX-ADR-26): if the process dies between the two, the step reads "up to date" and the
        // missing indexes are not rebuilt; the queue still works, only slower.
        for (const statement of plan.concurrent) await client.query(statement);
      }
    },
  };
}

/**
 * pg-boss renders a migration as one script: the transactional block (`BEGIN … COMMIT;`) followed
 * by inlined `CREATE INDEX CONCURRENTLY` builds, each preceded by an `-- inlined from` comment and
 * separated by `;` (pg-boss `migrationStore.migrate`). Splits it back into those pieces.
 */
export function splitMigrationPlan(plan: string): {
  transaction: string;
  concurrent: string[];
} {
  const end = plan.lastIndexOf('COMMIT;');
  if (end < 0) throw new Error('pg-boss migration plan has no COMMIT');
  const transaction = plan.slice(0, end + 'COMMIT;'.length);
  const concurrent = plan
    .slice(end + 'COMMIT;'.length)
    .split(/;\s*(?=--\s*inlined from|$)/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
  for (const statement of concurrent) {
    if (
      !/^(--[^\n]*\n\s*)*CREATE (UNIQUE )?INDEX CONCURRENTLY /i.test(statement)
    ) {
      throw new Error(
        'unexpected statement after COMMIT in the pg-boss migration plan',
      );
    }
  }
  return { transaction, concurrent };
}
