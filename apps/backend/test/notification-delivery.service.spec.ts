import { NotificationDeliveryStatus } from '@solis/database';

import type { PrismaService } from '../src/database/prisma.service';
import { NotificationDeliveryService } from '../src/notifications/notification-delivery.service';

function candidate(attempts: number) {
  return {
    attempts,
    id: 'delivery-1',
    notification: {
      body: 'Mensagem Solis',
      title: 'Atualizacao',
      user: { email: 'driver@example.com' },
    },
  };
}

interface DeliveryUpdateInput {
  data: {
    lastError?: string;
    providerMessageId?: string;
    status: NotificationDeliveryStatus;
  };
}

describe('NotificationDeliveryService', () => {
  it('claims and completes an email delivery', async () => {
    const delivery = candidate(0);
    const update = jest
      .fn<Promise<void>, [DeliveryUpdateInput]>()
      .mockResolvedValue(undefined);
    const prisma = {
      notificationDelivery: {
        findMany: jest.fn().mockResolvedValue([delivery]),
        update,
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
    };
    const email = { send: jest.fn().mockResolvedValue({ messageId: 'smtp-1' }) };
    const service = new NotificationDeliveryService(
      prisma as unknown as PrismaService,
      email,
    );

    await expect(service.runOnce(new Date('2026-08-10T12:00:00.000Z'))).resolves.toBe(1);
    expect(email.send).toHaveBeenCalledWith({
      body: 'Mensagem Solis',
      subject: 'Atualizacao',
      to: 'driver@example.com',
    });
    const updateInput = update.mock.calls[0]?.[0];
    expect(updateInput?.data).toMatchObject({
      providerMessageId: 'smtp-1',
      status: NotificationDeliveryStatus.DELIVERED,
    });
  });

  it('moves the fifth failed attempt to the failed queue without leaking the error', async () => {
    const delivery = candidate(4);
    const update = jest
      .fn<Promise<void>, [DeliveryUpdateInput]>()
      .mockResolvedValue(undefined);
    const prisma = {
      notificationDelivery: {
        findMany: jest.fn().mockResolvedValue([delivery]),
        update,
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
    };
    const email = { send: jest.fn().mockRejectedValue(new Error('secret provider detail')) };
    const service = new NotificationDeliveryService(
      prisma as unknown as PrismaService,
      email,
    );

    await expect(service.runOnce(new Date('2026-08-10T12:00:00.000Z'))).resolves.toBe(1);
    const updateInput = update.mock.calls[0]?.[0];
    expect(updateInput?.data).toMatchObject({
      lastError: 'Error',
      status: NotificationDeliveryStatus.FAILED,
    });
  });
});
