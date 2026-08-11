import { randomUUID } from 'node:crypto';
import { UserRole } from '@solis/database';

import { PrismaService } from '../src/database/prisma.service';

const describeDatabase = process.env.RUN_DB_TESTS === 'true' ? describe : describe.skip;

describeDatabase('smart feature persistence', () => {
  const prisma = new PrismaService();
  const tenantId = '20202020-2020-4020-8020-202020202020';
  const userId = randomUUID();
  const eventId = randomUUID();

  beforeAll(async () => {
    await prisma.$connect();
    await prisma.user.create({
      data: {
        email: `smart-${userId}@solis.local`,
        id: userId,
        name: 'Smart Integration',
        passwordHash: 'integration-only',
        role: UserRole.DRIVER,
        tenantId,
      },
    });
  });

  afterAll(async () => {
    await prisma.smartRecommendationEvent.deleteMany({ where: { userId } });
    await prisma.user.delete({ where: { id: userId } });
    await prisma.$disconnect();
  });

  it('persists explainable evaluation data and scopes retrieval by tenant and user', async () => {
    await prisma.smartRecommendationEvent.create({
      data: {
        candidateCount: 2,
        fallbackUsed: false,
        id: eventId,
        latencyMs: 12,
        rankingVersion: 'rules-v1',
        recommendations: [{ components: { distance: 1 }, id: 'station-a', score: 91 }],
        tenantId,
        userId,
      },
    });
    await expect(prisma.smartRecommendationEvent.findFirst({
      where: { id: eventId, tenantId, userId },
    })).resolves.toMatchObject({ candidateCount: 2, rankingVersion: 'rules-v1' });
    await expect(prisma.smartRecommendationEvent.findFirst({
      where: { id: eventId, tenantId: randomUUID(), userId },
    })).resolves.toBeNull();
  });
});
