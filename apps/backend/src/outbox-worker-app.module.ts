import { Module } from '@nestjs/common';

import { DistributedModule } from './distributed/distributed.module';
import { MetricsModule } from './observability/metrics/metrics.module';
import { TracingModule } from './observability/tracing/tracing.module';
import { OutboxModule } from './outbox/outbox.module';

@Module({ imports: [DistributedModule, MetricsModule, TracingModule, OutboxModule] })
export class OutboxWorkerAppModule {}
