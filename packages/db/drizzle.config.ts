// SPDX-License-Identifier: AGPL-3.0-only
import { defineConfig } from 'drizzle-kit';

// Generates SQL migrations from the schema (VX-ADR-24). Migrations are applied by the runner in
// src/lib/runner.ts at startup (VX-ADR-25), never by `drizzle-kit migrate`.
export default defineConfig({
  dialect: 'postgresql',
  schema: './src/schema/index.ts',
  out: './drizzle',
});
