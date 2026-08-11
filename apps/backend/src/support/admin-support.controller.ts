import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';

import { type AuthUser, CurrentUser } from '../auth/auth-user';
import type { CorrelatedRequest } from '../common/correlation-id.middleware';
import { RequireAdminPermissions } from '../admin/access/admin-access';
import { AdminPermissionGuard } from '../admin/access/admin-permission.guard';
import { AdminSupportMessageDto } from './dto/admin-support-message.dto';
import { AdminUpdateSupportTicketDto } from './dto/admin-update-support-ticket.dto';
import { SupportService } from './support.service';

@ApiBearerAuth()
@ApiTags('admin-support')
@UseGuards(AdminPermissionGuard)
@Controller('v1/admin/support/tickets')
export class AdminSupportController {
  constructor(private readonly support: SupportService) {}

  @RequireAdminPermissions('support.read')
  @Get()
  list(@CurrentUser() user: AuthUser): Promise<unknown> {
    return this.support.listForAdmin(user.tenantId);
  }

  @RequireAdminPermissions('support.read')
  @Get(':id')
  get(
    @Param('id', ParseUUIDPipe) ticketId: string,
    @CurrentUser() user: AuthUser,
  ): Promise<unknown> {
    return this.support.getForAdmin(ticketId, user.tenantId);
  }

  @RequireAdminPermissions('support.manage')
  @Patch(':id')
  update(
    @Param('id', ParseUUIDPipe) ticketId: string,
    @Body() input: AdminUpdateSupportTicketDto,
    @CurrentUser() user: AuthUser,
    @Req() request: CorrelatedRequest,
  ): Promise<unknown> {
    return this.support.updateForAdmin(
      ticketId,
      input,
      user,
      request.correlationId,
    );
  }

  @RequireAdminPermissions('support.manage')
  @Post(':id/messages')
  message(
    @Param('id', ParseUUIDPipe) ticketId: string,
    @Body() input: AdminSupportMessageDto,
    @CurrentUser() user: AuthUser,
    @Req() request: CorrelatedRequest,
  ): Promise<unknown> {
    return this.support.addAdminMessage(
      ticketId,
      input.body,
      input.internal,
      user,
      request.correlationId,
    );
  }
}
