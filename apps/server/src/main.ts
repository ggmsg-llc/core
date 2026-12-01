import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app/app.module.js';

const app = await NestFactory.create(AppModule);
const globalPrefix = 'api';
app.setGlobalPrefix(globalPrefix);
const port = process.env['PORT'] ?? 8080;
await app.listen(port);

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
  `Application is running on: http://localhost:${port}/${globalPrefix}`,
);
