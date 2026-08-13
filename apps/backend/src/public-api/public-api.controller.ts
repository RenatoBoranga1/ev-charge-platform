import {
  BadRequestException, Body, Controller, Get, Headers, Param, ParseUUIDPipe, Post, Query, Req, UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiOperation, ApiTags } from '@nestjs/swagger';

import { Public } from '../auth/public.decorator';
import type { CorrelatedRequest } from '../common/correlation-id.middleware';
import type { M2MRequest } from '../m2m/m2m-scope.guard';
import { M2MScopeGuard } from '../m2m/m2m-scope.guard';
import { RequireM2MScopes } from '../m2m/m2m-scope';
import {
  PublicConnectorQueryDto, PublicPaymentQueryDto, PublicRemoteCommandDto,
  PublicSessionQueryDto, PublicStationQueryDto,
} from './dto/public-api.dto';
import { PublicApiFeatureGuard } from './public-api-feature.guard';
import { PublicApiRateLimitGuard } from './public-api-rate-limit.guard';
import { PublicApiService } from './public-api.service';

function idempotencyKey(value: string | undefined): string {
  const normalized = value?.trim();
  if (!normalized || normalized.length > 160) {
    throw new BadRequestException({
      code: 'INVALID_IDEMPOTENCY_KEY',
      message: 'Idempotency-Key must contain between 1 and 160 characters.',
    });
  }
  return normalized;
}

@ApiBearerAuth()
@ApiTags('public-api-v1')
@Public()
@UseGuards(M2MScopeGuard, PublicApiFeatureGuard, PublicApiRateLimitGuard)
@Controller('v1/public')
export class PublicApiController {
  constructor(private readonly api: PublicApiService) {}

  @ApiOperation({ summary: 'List tenant stations' })
  @RequireM2MScopes('stations:read')
  @Get('stations')
  stations(@Req() request: M2MRequest, @Query() query: PublicStationQueryDto): unknown {
    return this.api.stations(request.m2m.tenantId, query);
  }

  @ApiOperation({ summary: 'Get a tenant station with connectors and tariffs' })
  @RequireM2MScopes('stations:read')
  @Get('stations/:id')
  station(@Req() request: M2MRequest, @Param('id', new ParseUUIDPipe()) id: string): unknown {
    return this.api.station(request.m2m.tenantId, id);
  }

  @RequireM2MScopes('connectors:read')
  @Get('connectors')
  connectors(@Req() request: M2MRequest, @Query() query: PublicConnectorQueryDto): unknown {
    return this.api.connectors(request.m2m.tenantId, query);
  }

  @RequireM2MScopes('sessions:read')
  @Get('charging-sessions')
  sessions(@Req() request: M2MRequest, @Query() query: PublicSessionQueryDto): unknown {
    return this.api.sessions(request.m2m.tenantId, query);
  }

  @RequireM2MScopes('sessions:read')
  @Get('charging-sessions/:id')
  session(@Req() request: M2MRequest, @Param('id', new ParseUUIDPipe()) id: string): unknown {
    return this.api.session(request.m2m.tenantId, id);
  }

  @RequireM2MScopes('payments:read')
  @Get('payments')
  payments(@Req() request: M2MRequest, @Query() query: PublicPaymentQueryDto): unknown {
    return this.api.payments(request.m2m.tenantId, query);
  }

  @ApiHeader({ name: 'Idempotency-Key', required: true })
  @RequireM2MScopes('sessions:write')
  @Post('remote-commands')
  command(
    @Req() request: M2MRequest & CorrelatedRequest,
    @Headers('idempotency-key') key: string | undefined,
    @Body() input: PublicRemoteCommandDto,
  ): unknown {
    return this.api.command(request, idempotencyKey(key), input, {
      correlationId: request.correlationId,
      ipAddress: request.ip,
      userAgent: request.header('user-agent'),
    });
  }
}
