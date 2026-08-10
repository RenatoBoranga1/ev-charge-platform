import { Controller, Get, Res } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';

import { Public } from '../auth/public.decorator';
import { HealthService, type ReadinessSnapshot } from './health.service';

@ApiTags('health')
@Controller('health')
export class HealthController {
  constructor(private readonly health: HealthService) {}

  @Public()
  @Get('live')
  live(): ReturnType<HealthService['live']> {
    return this.health.live();
  }

  @Public()
  @Get('ready')
  async ready(@Res({ passthrough: true }) response: Response): Promise<ReadinessSnapshot> {
    const result = await this.health.readiness();
    if (result.status !== 'ok') response.status(503);
    return result;
  }

  @Public()
  @Get()
  async check(@Res({ passthrough: true }) response: Response): Promise<ReadinessSnapshot> {
    return this.ready(response);
  }
}
