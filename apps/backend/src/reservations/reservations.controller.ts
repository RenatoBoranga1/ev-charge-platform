import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Headers,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiTags } from '@nestjs/swagger';

import { type AuthUser, CurrentUser } from '../auth/auth-user';
import type { CorrelatedRequest } from '../common/correlation-id.middleware';
import { RequireTenantFeatures } from '../tenancy/tenant-feature';
import { TenantFeatureGuard } from '../tenancy/tenant-feature.guard';
import { CancelReservationDto } from './dto/cancel-reservation.dto';
import { CreateReservationDto } from './dto/create-reservation.dto';
import { ListReservationsDto } from './dto/list-reservations.dto';
import { ReservationAvailabilityDto } from './dto/reservation-availability.dto';
import { ReservationsService } from './reservations.service';

function requiredIdempotencyKey(value: string | undefined): string {
  const key = value?.trim();
  if (!key || key.length > 160) {
    throw new BadRequestException({
      code: 'IDEMPOTENCY_KEY_REQUIRED',
      message: 'Idempotency-Key e obrigatoria e deve ter ate 160 caracteres.',
    });
  }
  return key;
}

@ApiBearerAuth()
@ApiTags('reservations')
@UseGuards(TenantFeatureGuard)
@RequireTenantFeatures('RESERVATIONS')
@Controller('v1/reservations')
export class ReservationsController {
  constructor(private readonly reservations: ReservationsService) {}

  @Get('availability')
  availability(
    @Query() query: ReservationAvailabilityDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.reservations.availability(query, user);
  }

  @ApiHeader({ name: 'Idempotency-Key', required: true })
  @Post()
  create(
    @Body() input: CreateReservationDto,
    @CurrentUser() user: AuthUser,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Req() request: CorrelatedRequest,
  ) {
    return this.reservations.create(
      input,
      user,
      requiredIdempotencyKey(idempotencyKey),
      request.correlationId,
    );
  }

  @Get()
  list(@Query() query: ListReservationsDto, @CurrentUser() user: AuthUser) {
    return this.reservations.list(query, user);
  }

  @Get(':id')
  get(
    @Param('id', ParseUUIDPipe) reservationId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.reservations.get(reservationId, user);
  }

  @ApiHeader({ name: 'Idempotency-Key', required: true })
  @Post(':id/cancel')
  cancel(
    @Param('id', ParseUUIDPipe) reservationId: string,
    @Body() input: CancelReservationDto,
    @CurrentUser() user: AuthUser,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Req() request: CorrelatedRequest,
  ) {
    return this.reservations.cancel(
      reservationId,
      input,
      user,
      requiredIdempotencyKey(idempotencyKey),
      request.correlationId,
    );
  }
}
