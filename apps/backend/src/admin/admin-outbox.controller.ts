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

import { CurrentUser, type AuthUser } from '../auth/auth-user';
import type { CorrelatedRequest } from '../common/correlation-id.middleware';
import {
  RequireAdminPermissions,
  type AdminRequest,
} from './access/admin-access';
import { AdminPermissionGuard } from './access/admin-permission.guard';
import { AdminOutboxService } from './admin-outbox.service';
import {
  AdminOutboxActionDto,
  AdminOutboxListQueryDto,
} from './dto/admin.dto';

function requiredIdempotencyKey(value: string | undefined): string {
  const key = value?.trim();
  if (!key || key.length > 160) {
    throw new BadRequestException(
      'Idempotency-Key obrigatoria e limitada a 160 caracteres.',
    );
  }
  return key;
}

function requestContext(request: AdminRequest & CorrelatedRequest) {
  return {
    correlationId: request.correlationId,
    ipAddress: request.ip,
    userAgent: request.header('user-agent'),
  };
}

@ApiBearerAuth()
@ApiTags('admin-outbox')
@UseGuards(AdminPermissionGuard)
@Controller('v1/admin/operations/outbox')
export class AdminOutboxController {
  constructor(private readonly outbox: AdminOutboxService) {}

  @RequireAdminPermissions('operations.outbox.read')
  @Get()
  list(
    @CurrentUser() user: AuthUser,
    @Query() query: AdminOutboxListQueryDto,
  ) {
    return this.outbox.list(user.tenantId, query);
  }

  @RequireAdminPermissions('operations.outbox.read')
  @Get('dlq')
  deadLetter(
    @CurrentUser() user: AuthUser,
    @Query() query: AdminOutboxListQueryDto,
  ) {
    return this.outbox.list(user.tenantId, query, true);
  }

  @RequireAdminPermissions('operations.outbox.read')
  @Get(':id')
  get(
    @CurrentUser() user: AuthUser,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    return this.outbox.get(user.tenantId, id);
  }

  @ApiHeader({ name: 'Idempotency-Key', required: true })
  @RequireAdminPermissions('operations.outbox.retry')
  @Post(':id/retry')
  retry(
    @CurrentUser() user: AuthUser,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() input: AdminOutboxActionDto,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Req() request: AdminRequest & CorrelatedRequest,
  ): Promise<unknown> {
    return this.outbox.retry(
      user,
      id,
      input,
      requiredIdempotencyKey(idempotencyKey),
      requestContext(request),
    );
  }

  @ApiHeader({ name: 'Idempotency-Key', required: true })
  @RequireAdminPermissions('operations.outbox.discard')
  @Post(':id/discard')
  discard(
    @CurrentUser() user: AuthUser,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() input: AdminOutboxActionDto,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Req() request: AdminRequest & CorrelatedRequest,
  ): Promise<unknown> {
    return this.outbox.discard(
      user,
      id,
      input,
      requiredIdempotencyKey(idempotencyKey),
      requestContext(request),
    );
  }
}
