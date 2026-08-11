import { type Prisma, ReservationStatus } from '@solis/database';

import type { PrismaService } from '../src/database/prisma.service';
import type {
  DistributedLockLease,
  DistributedLockService,
} from '../src/distributed/distributed-lock.service';
import type { DomainEvent } from '../src/outbox/domain-event-publisher';
import { ReservationLifecycleService } from '../src/reservations/reservation-lifecycle.service';

describe('ReservationLifecycleService', () => {
  it('emits an upcoming reminder exactly once under the lifecycle lock', async () => {
    const now = new Date('2026-08-10T12:00:00.000Z');
    const reservation = {
      id: 'reservation-1',
      startsAt: new Date('2026-08-10T12:20:00.000Z'),
      tenantId: 'tenant-1',
      userId: 'user-1',
      version: 2,
    };
    let changed = false;
    const tx = {
      auditLog: { create: jest.fn().mockResolvedValue(undefined) },
      reservation: {
        findUniqueOrThrow: jest.fn().mockResolvedValue(reservation),
        updateMany: jest.fn().mockImplementation(() => {
          if (changed) return Promise.resolve({ count: 0 });
          changed = true;
          return Promise.resolve({ count: 1 });
        }),
      },
    };
    const prisma = {
      $transaction: jest.fn((operation: (client: typeof tx) => unknown) => operation(tx)),
      reservation: {
        findMany: jest.fn().mockImplementation(
          ({ where }: { where: { reminderSentAt?: null; status: ReservationStatus } }) =>
          Promise.resolve(
            where.status === ReservationStatus.CONFIRMED && where.reminderSentAt === null
              ? [{ id: reservation.id }]
              : [],
          ),
        ),
      },
    };
    const locks = {
      runExclusive: jest.fn(
        async (_name: string, operation: (lease: DistributedLockLease) => Promise<unknown>) => ({
          acquired: true,
          fencingToken: '1',
          value: await operation({
            assertOwned: jest.fn(),
            fencingToken: '1',
            name: 'reservations:lifecycle',
            owner: 'test',
          }),
        }),
      ),
    };
    const publish = jest
      .fn<Promise<void>, [event: DomainEvent, transaction?: Prisma.TransactionClient]>()
      .mockResolvedValue(undefined);
    const outbox = { publish };
    const service = new ReservationLifecycleService(
      prisma as unknown as PrismaService,
      locks as unknown as DistributedLockService,
      outbox,
    );

    await expect(service.runOnce(now)).resolves.toEqual({ expired: 0, noShow: 0, reminded: 1 });
    await expect(service.runOnce(now)).resolves.toEqual({ expired: 0, noShow: 0, reminded: 0 });
    expect(publish).toHaveBeenCalledTimes(1);
    const published = publish.mock.calls[0]?.[0];
    expect(published).toMatchObject({
      eventType: 'ReservationReminder',
      payload: { userId: reservation.userId },
    });
  });
});
