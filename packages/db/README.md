# @vectora-os/db

Drizzle schema, SQL migrations and the migration runner (VX-ADR-24, VX-ADR-25).

- `src/schema/` — Drizzle schema; each server module adds its own tables.
- `drizzle/` — SQL migrations from `pnpm nx run db:generate` (`drizzle-kit generate`). Reviewed by a human; never edited after merge.
- `runMigrations()` — applies migration steps under a Postgres advisory lock, refuses downgrades and edited migrations, and backs up a non-empty database with `PgDumpBackup` first.
- `waitForSchema()` — for `ROLE=api`, which never migrates.

Operations: [docs/database.md](../../docs/database.md).

## Tests

`pnpm nx test db` builds the package and runs the integration tests on the Postgres image from `deploy/docker-compose.yml` (Testcontainers, Docker required). `pg_dump` runs inside the test container through `src/testing/pg-dump-shim.mjs`, so no local PostgreSQL client is needed.
