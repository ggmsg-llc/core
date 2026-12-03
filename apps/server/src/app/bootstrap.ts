// SPDX-License-Identifier: AGPL-3.0-only
import type {
  DynamicModule,
  INestApplicationContext,
  Type,
} from '@nestjs/common';
import { NestFactory } from '@nestjs/core';

/**
 * ROLE=worker (spec §4): job handlers only, no HTTP server. Shutdown hooks let the queue
 * finish running handlers on SIGTERM.
 */
export async function createWorkerContext(
  module: Type | DynamicModule,
): Promise<INestApplicationContext> {
  const context = await NestFactory.createApplicationContext(module);
  context.enableShutdownHooks();
  return context;
}
