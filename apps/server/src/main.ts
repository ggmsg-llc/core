// SPDX-License-Identifier: AGPL-3.0-only
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { NodeAdapter, type NestNodeApplication } from '@nestjs/platform-node';
import { AppModule } from './app/app.module.js';
import { MigrationError } from '@vectora-os/db';
import { createWorkerContext } from './app/bootstrap.js';
import {
  migrationConfigFromEnv,
  prepareDatabase,
} from './app/database/migrations.js';
import { configureApp, listenHost } from './app/configure-app.js';
import { parseRole } from './app/queue/queue.config.js';
import { serveWeb, webDir } from './app/web/web-static.js';

const role = parseRole(process.env['ROLE']);

// Schema first (spec §8): pg-boss and the modules start only on a database at this build's version.
try {
  await prepareDatabase(role, migrationConfigFromEnv());
} catch (error) {
  if (error instanceof MigrationError) {
    Logger.error(error.message, 'Migrations');
    process.exit(error.exitCode);
  }
  throw error;
}

if (role === 'worker') {
  await createWorkerContext(AppModule);
  Logger.log('Worker is running (ROLE=worker)');
} else {
  const app = await NestFactory.create<NestNodeApplication>(
    AppModule,
    new NodeAdapter(),
  );
  app.enableShutdownHooks();
  configureApp(app);
  const web = webDir(process.env, import.meta.dirname);
  if (!serveWeb(app, web)) {
    Logger.log(`No web build in ${web}; serving the API only`);
  }
  const port = process.env['PORT'] ?? 8080;
  const host = listenHost();
  await app.listen(port, host);

  // `nx serve` waits for this signal; @nx/js is a dev dependency and is absent in production.
  if (process.env['NX_READY_SIGNAL_SOCKET']) {
    try {
      const { emitReadySignal } = await import('@nx/js/ready-signal');
      emitReadySignal(app.getHttpServer());
    } catch {
      // not started by nx serve
    }
  }

  Logger.log(
    `Application is running on: http://${host}:${port}/api (MCP: /mcp, ROLE=${role})`,
  );
}
