// SPDX-License-Identifier: AGPL-3.0-only
import type pg from 'pg';

/** Where one part of the schema stands against this build. */
export interface MigrationStepStatus {
  step: string;
  /** Last applied version; `null` when nothing of this step is installed yet. */
  current: string | null;
  /** The version this build expects. */
  target: string;
  pending: boolean;
}

/**
 * One independently versioned part of the schema (Drizzle migrations, the pg-boss schema).
 * The runner asks every step for its status before it changes anything, so `status` throws
 * `SchemaDowngradeError` or `MigrationMismatchError` instead of reporting those states.
 */
export interface MigrationStep {
  readonly name: string;
  status(client: pg.ClientBase): Promise<MigrationStepStatus>;
  apply(client: pg.ClientBase): Promise<void>;
}

/** Messages only: callers never pass connection strings, SQL or data here. */
export interface MigrationLogger {
  log(message: string): void;
  warn(message: string): void;
}

export const consoleLogger: MigrationLogger = {
  log: (message) => console.log(message),
  warn: (message) => console.warn(message),
};
