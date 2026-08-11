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

import { RequireAdminPermissions } from '../admin/access/admin-access';
import { AdminPermissionGuard } from '../admin/access/admin-permission.guard';
import { type AuthUser, CurrentUser } from '../auth/auth-user';
import type { CorrelatedRequest } from '../common/correlation-id.middleware';
import { CancelReservationDto } from './dto/cancel-reservation.dto';
import { ListReservationsDto } from './dto/list-reservations.dto';
import { ReservationsService } from './reservations.service';

function requiredKey(value: string | undefined): string {
  const key = value?.trim();
  if (!key || key.length > 160) {
    throw new BadRequestException('Idempotency-Key obrigatoria e limitada a 160 caracteres.');
  }
  return key;
}

@ApiBearerAuth()
@ApiTags('admin-reservations')
@UseGuards(AdminPermissionGuard)
@Controller('v1/admin/reservations')
export class AdminReservationsController {
  constructor(private readonly reservations: ReservationsService) {}

  @RequireAdminPermissions('reservations.read')
  @Get()
  list(
    @Query() query: ListReservationsDto,
    @CurrentUser() user: AuthUser,
  ): Promise<unknown> {
    return this.reservations.listForAdmin(query, user.tenantId);
  }

  @ApiHeader({ name: 'Idempotency-Key', required: true })
  @RequireAdminPermissions('reservations.manage')
  @Post(':id/cancel')
  cancel(
    @Param('id', ParseUUIDPipe) reservationId: string,
    @Body() input: CancelReservationDto,
    @CurrentUser() user: AuthUser,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Req() request: CorrelatedRequest,
  ): Promise<unknown> {
    return this.reservations.cancelForAdmin(
      reservationId,
      input,
      user,
      requiredKey(idempotencyKey),
      request.correlationId,
    );
  }
}
