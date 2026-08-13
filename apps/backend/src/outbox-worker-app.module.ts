import { Module } from '@nestjs/common';

import { DistributedModule } from './distributed/distributed.module';
import { MetricsModule } from './observability/metrics/metrics.module';
import { NotificationsModule } from './notifications/notifications.module';
import { WorkerMetricsServer } from './observability/metrics/worker-metrics-server';
import { TracingModule } from './observability/tracing/tracing.module';
import { OutboxModule } from './outbox/outbox.module';
import { WebhooksModule } from './webhooks/webhooks.module';

@Module({
  imports: [
    DistributedModule,
    MetricsModule,
    TracingModule,
    OutboxModule,
    NotificationsModule,
    WebhooksModule,
  ],
  providers: [WorkerMetricsServer],
})
export class OutboxWorkerAppModule {}
