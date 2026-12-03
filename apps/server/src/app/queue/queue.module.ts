// SPDX-License-Identifier: AGPL-3.0-only
import { type DynamicModule, Logger, Module } from '@nestjs/common';
import { QUEUE_CONFIG, type QueueConfig } from './queue.config.js';
import { QueueService } from './queue.service.js';

@Module({})
export class QueueModule {
  /** `config === null` (no DATABASE_URL) registers nothing; the API still starts. */
  static forRoot(config: QueueConfig | null): DynamicModule {
    if (!config) {
      new Logger(QueueModule.name).warn(
        'DATABASE_URL is not set: the job queue is disabled',
      );
      return { module: QueueModule };
    }
    return {
      module: QueueModule,
      global: true,
      providers: [
        { provide: QUEUE_CONFIG, useValue: config },
        {
          provide: QueueService,
          inject: [QUEUE_CONFIG],
          useFactory: (queueConfig: QueueConfig) =>
            new QueueService(queueConfig),
        },
      ],
      exports: [QueueService],
    };
  }
}
