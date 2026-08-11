import {
  Injectable,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';
import {
  NotificationChannel,
  NotificationDeliveryStatus,
} from '@solis/database';

import { SafeLogger } from '../common/safe-logger';
import { environment } from '../config/environment';
import { PrismaService } from '../database/prisma.service';
import { EmailGateway } from './email/email.gateway';

@Injectable()
export class NotificationDeliveryService
  implements OnApplicationBootstrap, OnApplicationShutdown
{
  private readonly logger = new SafeLogger(NotificationDeliveryService.name);
  private timer?: NodeJS.Timeout;

  constructor(
    private readonly prisma: PrismaService,
    private readonly email: EmailGateway,
  ) {}

  onApplicationBootstrap(): void {
    if (!environment.outboxWorkerEnabled) return;
    this.timer = setInterval(() => void this.runOnce(), 5_000);
    this.timer.unref();
  }

  onApplicationShutdown(): void {
    if (this.timer) clearInterval(this.timer);
  }

  async runOnce(now = new Date()): Promise<number> {
    const candidates = await this.prisma.notificationDelivery.findMany({
      include: { notification: { include: { user: { select: { email: true } } } } },
      take: 20,
      where: {
        availableAt: { lte: now },
        channel: NotificationChannel.EMAIL,
        status: NotificationDeliveryStatus.PENDING,
      },
    });
    let processed = 0;
    for (const candidate of candidates) {
      const claim = await this.prisma.notificationDelivery.updateMany({
        data: {
          attempts: { increment: 1 },
          status: NotificationDeliveryStatus.PROCESSING,
        },
        where: { id: candidate.id, status: NotificationDeliveryStatus.PENDING },
      });
      if (claim.count !== 1) continue;
      try {
        const receipt = await this.email.send({
          body: candidate.notification.body,
          subject: candidate.notification.title,
          to: candidate.notification.user.email,
        });
        await this.prisma.notificationDelivery.update({
          data: {
            deliveredAt: new Date(),
            lastError: null,
            providerMessageId: receipt.messageId,
            status: NotificationDeliveryStatus.DELIVERED,
          },
          where: { id: candidate.id },
        });
      } catch (error) {
        const attempts = candidate.attempts + 1;
        await this.prisma.notificationDelivery.update({
          data: {
            availableAt: new Date(now.getTime() + Math.min(3_600_000, 2 ** attempts * 5_000)),
            lastError: (error instanceof Error ? error.name : 'UnknownError').slice(0, 128),
            status:
              attempts >= 5
                ? NotificationDeliveryStatus.FAILED
                : NotificationDeliveryStatus.PENDING,
          },
          where: { id: candidate.id },
        });
        this.logger.event('warn', 'notifications.email.failed', {
          attempts,
          deliveryId: candidate.id,
          errorName: error instanceof Error ? error.name : 'UnknownError',
        });
      }
      processed += 1;
    }
    return processed;
  }
}
