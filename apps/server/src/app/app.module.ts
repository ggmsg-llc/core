// SPDX-License-Identifier: AGPL-3.0-only
import { Module } from '@nestjs/common';
import { HealthController } from './health/health.controller.js';
import { McpModule } from './mcp/mcp.module.js';
import { queueConfigFromEnv } from './queue/queue.config.js';
import { QueueModule } from './queue/queue.module.js';

@Module({
  imports: [McpModule, QueueModule.forRoot(queueConfigFromEnv())],
  controllers: [HealthController],
})
export class AppModule {}
