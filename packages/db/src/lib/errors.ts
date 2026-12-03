// SPDX-License-Identifier: AGPL-3.0-only
/** Exit code of a process that refuses to start on a database it must not touch. */
export const EXIT_SCHEMA_INCOMPATIBLE = 3;

/** Base class: every migration failure carries a message meant for the operator. */
export class MigrationError extends Error {
  readonly exitCode: number = 1;

  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = new.target.name;
  }
}

/** The database is ahead of this build (an older image started on a newer schema). */
export class SchemaDowngradeError extends MigrationError {
  override readonly exitCode = EXIT_SCHEMA_INCOMPATIBLE;
}

/** Applied migrations and the migrations of this build disagree (edited or out of order). */
export class MigrationMismatchError extends MigrationError {
  override readonly exitCode = EXIT_SCHEMA_INCOMPATIBLE;
}

/** Another process held the migration lock for longer than allowed. */
export class MigrationLockTimeoutError extends MigrationError {}

/** The pre-migration backup could not be made; nothing was migrated. */
export class BackupError extends MigrationError {}

/** ROLE=api: the schema did not reach this build's version in time. */
export class SchemaNotReadyError extends MigrationError {}
