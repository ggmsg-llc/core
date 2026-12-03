// SPDX-License-Identifier: AGPL-3.0-only
/**
 * Manual migrations in the Vectora image (VX-ADR-25):
 *   docker compose run --rm vectora node migrate.js            # migrate now (same lock and backup as startup)
 *   docker compose run --rm vectora node migrate.js --status   # show where the schema stands
 * Exit codes: 0 done, 1 failed, 3 the database is newer than this build or its migrations differ.
 */
import { MigrationError, migrationStatus } from '@vectora-os/db';
import {
  migrate,
  migrationConfigFromEnv,
  migrationSteps,
} from './app/database/migrations.js';

const config = migrationConfigFromEnv();
if (!config) {
  console.error('DATABASE_URL is not set');
  process.exit(1);
}

try {
  if (process.argv.includes('--status')) {
    for (const s of await migrationStatus(
      config.databaseUrl,
      migrationSteps(),
    )) {
      console.log(
        `${s.step}: ${s.current ?? 'not installed'} → ${s.target}${s.pending ? ' (pending)' : ' (up to date)'}`,
      );
    }
  } else {
    const report = await migrate(config, console);
    if (report.applied.length === 0) console.log('database is up to date');
  }
} catch (error) {
  if (error instanceof MigrationError) {
    console.error(error.message);
    process.exit(error.exitCode);
  }
  throw error;
}
