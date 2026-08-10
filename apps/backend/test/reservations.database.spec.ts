import { randomUUID } from 'node:crypto';
import { ReservationStatus, UserRole } from '@solis/database';

import { PrismaService } from '../src/database/prisma.service';

const describeDatabase = process.env.RUN_DB_TESTS === 'true' ? describe : describe.skip;

describeDatabase('reservation database invariants', () => {
  const prisma = new PrismaService();
  const tenantId = '20202020-2020-4020-8020-202020202020';
  const stationId = 'ef5a80bb-2090-45cb-83cd-bc04fc5e9a01';
  const connectorId = 'd7d92f80-36a3-47ec-bf60-b931453bdb39';
  const users = [randomUUID(), randomUUID()];
  const reservationIds: string[] = [];

  beforeAll(async () => {
    await prisma.$connect();
    for (const [index, id] of users.entries()) {
      await prisma.user.create({
        data: {
          email: `phase8-reservation-${index}-${id}@solis.local`,
          id,
          name: `Phase Eight ${index}`,
          passwordHash: 'integration-only',
          role: UserRole.DRIVER,
          tenantId,
        },
      });
    }
  });

  beforeEach(async () => {
    await prisma.reservation.deleteMany({ where: { userId: { in: users } } });
    reservationIds.length = 0;
  });

  afterAll(async () => {
    await prisma.reservation.deleteMany({ where: { userId: { in: users } } });
    await prisma.user.deleteMany({ where: { id: { in: users } } });
    await prisma.$disconnect();
  });

  function create(userId: string, offsetMinutes = 0) {
    const startsAt = new Date(Date.now() + (120 + offsetMinutes) * 60_000);
    const endsAt = new Date(startsAt.getTime() + 60 * 60_000);
    return prisma.reservation
      .create({
        data: {
          arrivalDeadlineAt: new Date(startsAt.getTime() + 15 * 60_000),
          connectorId,
          endsAt,
          idempotencyKey: randomUUID(),
          startsAt,
          stationId,
          status: ReservationStatus.CONFIRMED,
          tenantId,
          userId,
        },
      })
      .then((reservation) => {
        reservationIds.push(reservation.id);
        return reservation;
      });
  }

  it('prevents concurrent overlapping reservations on one connector', async () => {
    const results = await Promise.allSettled(users.map((userId) => create(userId)));
    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    expect(results.filter((result) => result.status === 'rejected')).toHaveLength(1);
    await expect(
      prisma.reservation.count({
        where: { connectorId, status: ReservationStatus.CONFIRMED, userId: { in: users } },
      }),
    ).resolves.toBe(1);
  });

  it('allows adjacent non-overlapping reservations', async () => {
    await create(users[0]!, 0);
    await expect(create(users[1]!, 60)).resolves.toMatchObject({
      connectorId,
      status: ReservationStatus.CONFIRMED,
    });
  });

  it('releases the schedule after cancellation', async () => {
    const first = await create(users[0]!);
    await prisma.reservation.update({
      data: { cancelledAt: new Date(), status: ReservationStatus.CANCELLED },
      where: { id: first.id },
    });
    await expect(create(users[1]!)).resolves.toBeDefined();
  });
});
