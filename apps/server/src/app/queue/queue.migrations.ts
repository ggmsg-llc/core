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
        await client.query(getMigrationPlans(PGBOSS_SCHEMA, current));
      }
    },
  };
}
