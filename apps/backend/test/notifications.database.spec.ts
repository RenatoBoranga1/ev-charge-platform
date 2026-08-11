import { randomUUID } from 'node:crypto';
import { NotificationDeliveryStatus, UserRole } from '@solis/database';

import { PrismaService } from '../src/database/prisma.service';
import type { EventEnvelope } from '../src/outbox/event-bus/event-bus';
import { NotificationsService } from '../src/notifications/notifications.service';

const describeDatabase = process.env.RUN_DB_TESTS === 'true' ? describe : describe.skip;

describeDatabase('notification materialization', () => {
  const prisma = new PrismaService();
  const notifications = new NotificationsService(prisma);
  const tenantId = '20202020-2020-4020-8020-202020202020';
  const userId = randomUUID();

  beforeAll(async () => {
    await prisma.$connect();
    await prisma.user.create({
      data: {
        email: `phase8-notifications-${userId}@solis.local`,
        id: userId,
        name: 'Phase Eight Notifications',
        passwordHash: 'integration-only',
        role: UserRole.DRIVER,
        tenantId,
      },
    });
  });

  beforeEach(async () => {
    await prisma.notification.deleteMany({ where: { userId } });
    await prisma.notificationPreference.deleteMany({ where: { userId } });
  });

  afterAll(async () => {
    await prisma.notification.deleteMany({ where: { userId } });
    await prisma.notificationPreference.deleteMany({ where: { userId } });
    await prisma.user.delete({ where: { id: userId } });
    await prisma.$disconnect();
  });

  function event(eventId = randomUUID()): EventEnvelope {
    return {
      aggregateId: randomUUID(),
      aggregateType: 'Reservation',
      eventId,
      eventType: 'ReservationConfirmed',
      occurredAt: new Date().toISOString(),
      payload: { startsAt: new Date().toISOString(), userId },
      schemaVersion: 1,
      tenantId,
    };
  }

  it('materializes in-app and email deliveries once for duplicate events', async () => {
    const input = event();
    await prisma.$transaction((tx) => notifications.materialize(input, tx));
    await prisma.$transaction((tx) => notifications.materialize(input, tx));
    const stored = await prisma.notification.findMany({
      include: { deliveries: true },
      where: { userId },
    });
    expect(stored).toHaveLength(1);
    expect(stored[0]?.deliveries).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ channel: 'IN_APP', status: NotificationDeliveryStatus.DELIVERED }),
        expect.objectContaining({ channel: 'EMAIL', status: NotificationDeliveryStatus.PENDING }),
      ]),
    );
  });

  it('honors a preference that disables all channels', async () => {
    await prisma.notificationPreference.create({
      data: {
        emailEnabled: false,
        eventType: 'ReservationConfirmed',
        inAppEnabled: false,
        pushEnabled: false,
        tenantId,
        userId,
      },
    });
    const result = await prisma.$transaction((tx) => notifications.materialize(event(), tx));
    expect(result).toEqual({ ignored: true });
    await expect(prisma.notification.count({ where: { userId } })).resolves.toBe(0);
  });
});
