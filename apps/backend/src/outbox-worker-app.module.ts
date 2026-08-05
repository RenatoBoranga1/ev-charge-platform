import { Module } from '@nestjs/common';

import { MetricsModule } from './observability/metrics/metrics.module';
import { TracingModule } from './observability/tracing/tracing.module';
import { OutboxModule } from './outbox/outbox.module';

@Module({ imports: [MetricsModule, TracingModule, OutboxModule] })
export class OutboxWorkerAppModule {}
