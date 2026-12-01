import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app/app.module.js';
import { configureApp, listenHost } from './app/configure-app.js';
import { parseRole } from './app/queue/queue.config.js';

const role = parseRole(process.env['ROLE']);

if (role === 'worker') {
  // Spec §4: a worker-only process runs job handlers and serves no HTTP.
  const context = await NestFactory.createApplicationContext(AppModule);
  context.enableShutdownHooks();
  Logger.log('Worker is running (ROLE=worker)');
} else {
  const app = await NestFactory.create(AppModule);
  app.enableShutdownHooks();
  configureApp(app);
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
