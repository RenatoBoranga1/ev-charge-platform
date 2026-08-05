import './observability/tracing/instrumentation';
import 'reflect-metadata';

import { NestFactory } from '@nestjs/core';

import { SafeLogger } from './common/safe-logger';
import { environment } from './config/environment';
import { OutboxWorkerAppModule } from './outbox-worker-app.module';

async function bootstrap(): Promise<void> {
  if (!environment.outboxWorkerEnabled) {
    throw new Error('The Outbox worker process requires OUTBOX_WORKER_ENABLED=true.');
  }
  const app = await NestFactory.createApplicationContext(OutboxWorkerAppModule, {
    bufferLogs: true,
  });
  app.useLogger(new SafeLogger('outbox-worker'));
  app.enableShutdownHooks(['SIGINT', 'SIGTERM']);
}

void bootstrap();
