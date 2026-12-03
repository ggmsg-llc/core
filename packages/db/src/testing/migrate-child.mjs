// SPDX-License-Identifier: AGPL-3.0-only
// A separate OS process that runs the built runner (dist/), for the "two processes start at
// once" test. Prints its MigrationReport as JSON on the last stdout line.
// argv: <migrationsFolder> <backupDir> <startAtEpochMs>; DATABASE_URL in the environment.
import { PgDumpBackup, drizzleStep, runMigrations } from '../../dist/index.js';
import { PG_DUMP_SHIM_PATH } from './shim-path.mjs';

const [folder, backupDir, startAt] = process.argv.slice(2);
const databaseUrl = process.env.DATABASE_URL;

// Both processes wait for the same moment, so they really race for the lock.
await new Promise((resolve) =>
  setTimeout(resolve, Math.max(0, Number(startAt) - Date.now())),
);

const report = await runMigrations({
  databaseUrl,
  steps: [drizzleStep(folder)],
  backup: new PgDumpBackup({
    databaseUrl,
    dir: backupDir,
    pgDump: { command: process.execPath, args: [PG_DUMP_SHIM_PATH] },
  }),
  lockPollMs: 50,
  logger: { log: () => undefined, warn: () => undefined },
});
console.log(JSON.stringify(report));
