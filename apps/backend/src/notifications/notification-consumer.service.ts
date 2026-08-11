import {
  Injectable,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';

import { SafeLogger } from '../common/safe-logger';
import { environment } from '../config/environment';
import { RedisStreamsConsumer } from '../outbox/event-bus/redis-streams-consumer';
import { NotificationsService } from './notifications.service';

@Injectable()
export class NotificationConsumerService
  implements OnApplicationBootstrap, OnApplicationShutdown
{
  private readonly logger = new SafeLogger(NotificationConsumerService.name);
  private loop?: Promise<void>;
  private stopping = false;

  constructor(
    private readonly consumer: RedisStreamsConsumer,
    private readonly notifications: NotificationsService,
  ) {}

  onApplicationBootstrap(): void {
    if (!environment.outboxWorkerEnabled || environment.eventBusDriver !== 'redis-streams') {
      return;
    }
    this.loop = this.runLoop();
  }

  async onApplicationShutdown(): Promise<void> {
    this.stopping = true;
    await this.loop;
  }

  async pollOnce(blockMs = 50) {
    return this.consumer.poll(
      {
        batchSize: 25,
        blockMs,
        consumerName: 'notifications-v1',
        groupName: 'notifications-v1',
        memberName: environment.instanceId,
        minimumIdleMs: 30_000,
        streamKey: environment.outboxStreamKey,
      },
      (event, transaction) => this.notifications.materialize(event, transaction),
    );
  }

  private async runLoop(): Promise<void> {
    while (!this.stopping) {
      try {
        await this.pollOnce(1_000);
      } catch (error) {
        this.logger.event('error', 'notifications.consumer.failed', {
          errorName: error instanceof Error ? error.name : 'UnknownError',
        });
        await new Promise((resolve) => setTimeout(resolve, 1_000));
      }
    }
  }
}
