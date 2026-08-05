import { Controller, Get, Res, UseGuards } from '@nestjs/common';
import type { Response } from 'express';

import { Public } from '../../auth/public.decorator';
import { MetricsAuthGuard } from './metrics-auth.guard';
import { PrometheusMetricsService } from './prometheus-metrics.service';

@Controller('metrics')
@UseGuards(MetricsAuthGuard)
export class MetricsController {
  constructor(private readonly metrics: PrometheusMetricsService) {}

  @Public()
  @Get()
  scrape(@Res() response: Response): void {
    response
      .type('text/plain; version=0.0.4; charset=utf-8')
      .send(this.metrics.render());
  }
}
