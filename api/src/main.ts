import { WaitlistWorker } from './waitlist/waitlist.worker.js';
import {PushWorker} from './notifications/push.worker.js';
import 'reflect-metadata';
import { ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import helmet from 'helmet';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { AppModule } from './app.module.js';
import { randomUUID } from 'node:crypto';
import { ApiErrorFilter, validationException } from './common/api-error.filter.js';
import { PendingExpiryWorker } from './bookings/pending-expiry.worker.js';
import { ChangeRequestExpiryWorker } from './bookings/change-request-expiry.worker.js';
import { OutboxWorker } from './notifications/outbox.worker.js';
import { AbsaWorker } from './reviews/absa/absa.worker.js';
import { configureBrowserCors } from './common/browser-origin.js';

export async function createApp() {
  const app = await NestFactory.create(AppModule, { rawBody: true });
  app.setGlobalPrefix('api/v1');
  app.use(helmet());
  configureBrowserCors(app);
  app.use(['/api/v1/waitlist', '/api/v1/media', '/api/v1/chat', '/api/v1/payments', '/api/v1/wallet'], (_request: unknown, response: { setHeader(name: string, value: string): void; vary(name: string): void }, next: () => void) => {
    response.setHeader('Cache-Control', 'private, no-store, max-age=0, must-revalidate');
    response.setHeader('Pragma', 'no-cache');
    response.setHeader('Expires', '0');
    response.vary('Authorization');
    next();
  });
  app.use((_request: unknown, response: { setHeader(name: string, value: string): void }, next: () => void) => { response.setHeader('x-request-id', randomUUID()); next(); });
  app.useGlobalFilters(new ApiErrorFilter());
  app.useGlobalPipes(new ValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: true,
    transform: true,
    validationError: { target: false, value: false },
    exceptionFactory: validationException,
  }));
  app.enableShutdownHooks();
  return app;
}

async function bootstrap() {
  const port = Number(process.env.PORT ?? 3000);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Invalid PORT');
  const app = await createApp();
  try {
    app.get(PendingExpiryWorker).start();
    app.get(ChangeRequestExpiryWorker).start();
    app.get(OutboxWorker).start();
    app.get(PushWorker).start();
    app.get(AbsaWorker).start();
    app.get(WaitlistWorker).start();
    await app.listen(port, process.env.HOST ?? '127.0.0.1');
  } catch (error) { await app.close(); throw error; }
}

const currentFile = fileURLToPath(import.meta.url);
const invokedFile = process.argv[1] ? resolve(process.argv[1]) : undefined;

// Nest CLI invokes the compiled ESM entry point as `dist/main` (without the
// `.js` extension), while import.meta.url resolves to `dist/main.js`.
if (invokedFile && (currentFile === invokedFile || currentFile === `${invokedFile}.js`)) {
  bootstrap().catch(() => { process.stderr.write('Backend startup failed\n'); process.exitCode = 1; });
}
