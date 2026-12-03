// SPDX-License-Identifier: AGPL-3.0-only
// Test-only stand-in for pg_dump: runs pg_dump 19 inside the Testcontainers Postgres, so tests
// exercise the real tool on hosts without postgresql-client-19. Called by PgDumpBackup exactly
// like pg_dump; the connection comes from PGUSER/PGPASSWORD/PGDATABASE, which `docker exec -e NAME`
// copies from this process's environment (never from arguments).
//
// Extra flags for failure tests: --shim-fail (exit 1), --shim-version=<major> (fake version).
import { spawn } from 'node:child_process';
import { createWriteStream } from 'node:fs';

const container = process.env.VECTORA_TEST_PG_CONTAINER;
if (!container) {
  console.error('VECTORA_TEST_PG_CONTAINER is not set');
  process.exit(2);
}

const args = process.argv.slice(2);
const fakeVersion = args.find((a) => a.startsWith('--shim-version='));

if (args.includes('--version') && fakeVersion) {
  console.log(`pg_dump (PostgreSQL) ${fakeVersion.split('=')[1]}.0`);
  process.exit(0);
}
if (args.includes('--shim-fail') && !args.includes('--version')) {
  console.error('pg_dump: error: simulated failure');
  process.exit(1);
}

const file = args.find((a) => a.startsWith('--file='))?.slice('--file='.length);
const pgArgs = args.filter(
  (a) => !a.startsWith('--file=') && !a.startsWith('--shim-'),
);
const child = spawn(
  'docker',
  [
    'exec',
    '-e',
    'PGUSER',
    '-e',
    'PGPASSWORD',
    '-e',
    'PGDATABASE',
    container,
    'pg_dump',
    ...(args.includes('--version') ? [] : ['-h', '127.0.0.1', '-p', '5432']),
    ...pgArgs,
  ],
  { stdio: ['ignore', file ? 'pipe' : 'inherit', 'inherit'] },
);
const written = file
  ? new Promise((resolve) =>
      child.stdout
        .pipe(createWriteStream(file, { flags: 'w' }))
        .on('finish', resolve),
    )
  : Promise.resolve();
const exited = new Promise((resolve) => child.on('close', resolve));
const [code] = await Promise.all([exited, written]);
process.exit(code ?? 1);
