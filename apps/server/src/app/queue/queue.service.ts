import {
  Logger,
  type OnApplicationShutdown,
  type OnModuleInit,
} from '@nestjs/common';
import {
  type Job,
  PgBoss,
  type Queue,
  type SendOptions,
  type WorkOptions,
} from 'pg-boss';
import { type QueueConfig, type Role, runsWorker } from './queue.config.js';

/**
 * The part of a `pg` client (or Drizzle transaction, later) that a job needs to join the
 * caller's transaction. A `PoolClient` inside `BEGIN … COMMIT` fits as is.
 */
export interface SqlExecutor {
  query(text: string, values?: unknown[]): Promise<{ rows: unknown[] }>;
}

export type QueueDefinition = Omit<Queue, 'name'>;

export interface QueueServiceOptions {
  /** How long `stop()` waits for running handlers. */
  stopTimeoutMs?: number;
  /** Wake workers by LISTEN/NOTIFY on queues defined with `notify: true` (one extra connection). */
  listenNotify?: boolean;
}

/**
 * Job queue on Postgres (pg-boss, VX-ADR-5). The `pgboss` schema belongs to this service;
 * modules enqueue and handle jobs only through it.
 */
export class QueueService implements OnModuleInit, OnApplicationShutdown {
  readonly role: Role;
  private readonly logger = new Logger(QueueService.name);
  private readonly boss: PgBoss;

  private readonly stopTimeoutMs: number;

  constructor(config: QueueConfig, options: QueueServiceOptions = {}) {
    this.role = config.role;
    this.stopTimeoutMs = options.stopTimeoutMs ?? 10_000;
    const worker = runsWorker(config.role);
    this.boss = new PgBoss({
      connectionString: config.databaseUrl,
      application_name: `vectora-${config.role}`,
      useListenNotify: options.listenNotify ?? false,
      migrate: true,
      // Maintenance and cron belong to the worker; an API-only process just enqueues.
      supervise: worker,
      schedule: worker,
    });
    // Messages only: job data and the connection string stay out of the logs.
    this.boss.on('error', (error: Error) =>
      this.logger.error(`queue error: ${error.message}`),
    );
  }

  async onModuleInit(): Promise<void> {
    await this.boss.start();
  }

  async onApplicationShutdown(): Promise<void> {
    await this.boss.stop({ graceful: true, timeout: this.stopTimeoutMs });
  }

  /** Creates the queue, or updates its retry/expiry policy when it already exists. */
  async define(name: string, options: QueueDefinition = {}): Promise<void> {
    if (await this.boss.getQueue(name)) {
      await this.boss.updateQueue(name, options);
    } else {
      await this.boss.createQueue(name, options);
    }
  }

  /**
   * Enqueues a job. With `tx`, the job is written in the caller's transaction: it becomes
   * visible to workers on COMMIT and disappears on ROLLBACK, together with the outbox row.
   */
  send(
    name: string,
    data: object,
    options: SendOptions = {},
    tx?: SqlExecutor,
  ): Promise<string | null> {
    return this.boss.send(name, data, {
      ...options,
      ...(tx
        ? { db: { executeSql: (text, values) => tx.query(text, values) } }
        : {}),
    });
  }

  /**
   * Registers a handler. In `ROLE=api` nothing is registered and `null` is returned:
   * jobs wait for a worker process.
   */
  async work<T extends object>(
    name: string,
    options: WorkOptions,
    handler: (jobs: Job<T>[]) => Promise<void>,
  ): Promise<string | null> {
    if (!runsWorker(this.role)) return null;
    return this.boss.work<T>(name, options, handler);
  }

  /** Direct access for tests and diagnostics; production code uses the methods above. */
  get pgBoss(): PgBoss {
    return this.boss;
  }
}
