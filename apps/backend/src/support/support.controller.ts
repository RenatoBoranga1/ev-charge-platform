import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';

import { type AuthUser, CurrentUser } from '../auth/auth-user';
import type { CorrelatedRequest } from '../common/correlation-id.middleware';
import { RequireTenantFeatures } from '../tenancy/tenant-feature';
import { TenantFeatureGuard } from '../tenancy/tenant-feature.guard';
import { CloseSupportTicketDto } from './dto/close-support-ticket.dto';
import { CreateSupportTicketDto } from './dto/create-support-ticket.dto';
import { SupportMessageDto } from './dto/support-message.dto';
import { SupportService } from './support.service';

@ApiBearerAuth()
@ApiTags('support')
@UseGuards(TenantFeatureGuard)
@RequireTenantFeatures('SUPPORT')
@Controller('v1/support/tickets')
export class SupportController {
  constructor(private readonly support: SupportService) {}

  @Post()
  create(
    @Body() input: CreateSupportTicketDto,
    @CurrentUser() user: AuthUser,
    @Req() request: CorrelatedRequest,
  ): Promise<unknown> {
    return this.support.create(input, user, request.correlationId);
  }

  @Get()
  list(@CurrentUser() user: AuthUser): Promise<unknown> {
    return this.support.listForDriver(user);
  }

  @Get(':id')
  get(
    @Param('id', ParseUUIDPipe) ticketId: string,
    @CurrentUser() user: AuthUser,
  ): Promise<unknown> {
    return this.support.getForDriver(ticketId, user);
  }

  @Post(':id/messages')
  message(
    @Param('id', ParseUUIDPipe) ticketId: string,
    @Body() input: SupportMessageDto,
    @CurrentUser() user: AuthUser,
    @Req() request: CorrelatedRequest,
  ): Promise<unknown> {
    return this.support.addDriverMessage(
      ticketId,
      input.body,
      user,
      request.correlationId,
    );
  }

  @Post(':id/close')
  close(
    @Param('id', ParseUUIDPipe) ticketId: string,
    @Body() input: CloseSupportTicketDto,
    @CurrentUser() user: AuthUser,
    @Req() request: CorrelatedRequest,
  ): Promise<unknown> {
    return this.support.closeForDriver(
      ticketId,
      input.version,
      user,
      request.correlationId,
    );
  }
}
