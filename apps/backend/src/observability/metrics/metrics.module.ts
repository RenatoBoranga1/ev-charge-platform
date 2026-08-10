import { Global, Module } from '@nestjs/common';

import { MetricsAuthGuard } from './metrics-auth.guard';
import { MetricsController } from './metrics.controller';
import { applicationMetrics, PrometheusMetricsService } from './prometheus-metrics.service';

@Global()
@Module({
  controllers: [MetricsController],
  providers: [
    MetricsAuthGuard,
    { provide: PrometheusMetricsService, useValue: applicationMetrics },
  ],
  exports: [PrometheusMetricsService],
})
export class MetricsModule {}
