import { Body, Controller, Get, Param, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';

import { type AuthUser, CurrentUser } from '../auth/auth-user';
import { ListNotificationsDto } from './dto/list-notifications.dto';
import { UpdateNotificationPreferenceDto } from './dto/update-notification-preference.dto';
import { NotificationsService } from './notifications.service';

@ApiBearerAuth()
@ApiTags('notifications')
@Controller('v1/notifications')
export class NotificationsController {
  constructor(private readonly notifications: NotificationsService) {}

  @Get()
  list(
    @Query() input: ListNotificationsDto,
    @CurrentUser() user: AuthUser,
  ): Promise<unknown> {
    return this.notifications.list(input, user);
  }

  @Get('unread-count')
  unreadCount(@CurrentUser() user: AuthUser) {
    return this.notifications.unreadCount(user);
  }

  @Post('read-all')
  markAllRead(@CurrentUser() user: AuthUser) {
    return this.notifications.markAllRead(user);
  }

  @Get('preferences')
  preferences(@CurrentUser() user: AuthUser) {
    return this.notifications.preferences(user);
  }

  @Patch('preferences/:eventType')
  updatePreference(
    @Param('eventType') eventType: string,
    @CurrentUser() user: AuthUser,
    @Body() input: UpdateNotificationPreferenceDto,
  ) {
    return this.notifications.updatePreference(eventType, input, user);
  }

  @Post(':id/read')
  markRead(@Param('id') notificationId: string, @CurrentUser() user: AuthUser) {
    return this.notifications.markRead(notificationId, user);
  }
}
