import { randomUUID } from 'node:crypto';

import { environment } from '../src/config/environment';
import { PrismaService } from '../src/database/prisma.service';
import { DistributedLockService } from '../src/distributed/distributed-lock.service';
import { RedisService } from '../src/redis/redis.service';
import { RetentionService } from '../src/retention/retention.service';

const describeDatabase = process.env.RUN_DB_TESTS === 'true' ? describe : describe.skip;

describeDatabase('database retention integration', () => {
  const prisma = new PrismaService();
  const redis = new RedisService();
  const locks = new DistributedLockService(redis);
  const retention = new RetentionService(prisma, locks);
  const tenantId = randomUUID();
  const userId = randomUUID();
  const oldTokenId = randomUUID();
  const freshTokenId = randomUUID();
  const runIds: string[] = [];
  const original = {
    retentionAuditLogDays: environment.retentionAuditLogDays,
    retentionBatchPauseMs: environment.retentionBatchPauseMs,
    retentionBatchSize: environment.retentionBatchSize,
    retentionDlqDays: environment.retentionDlqDays,
    retentionInvitationDays: environment.retentionInvitationDays,
    retentionMaxBatchesPerRun: environment.retentionMaxBatchesPerRun,
    retentionMeterValueDays: environment.retentionMeterValueDays,
    retentionOcppMessageDays: environment.retentionOcppMessageDays,
    retentionOutboxPublishedDays: environment.retentionOutboxPublishedDays,
    retentionRefreshTokenDays: environment.retentionRefreshTokenDays,
    retentionWebhookDays: environment.retentionWebhookDays,
  };

  beforeAll(async () => {
    await prisma.$connect();
    await redis.onModuleInit();
    Object.assign(environment, {
      retentionAuditLogDays: 0,
      retentionBatchPauseMs: 0,
      retentionBatchSize: 50,
      retentionDlqDays: 0,
      retentionInvitationDays: 36_500,
      retentionMaxBatchesPerRun: 2,
      retentionMeterValueDays: 36_500,
      retentionOcppMessageDays: 36_500,
      retentionOutboxPublishedDays: 36_500,
      retentionRefreshTokenDays: 365,
      retentionWebhookDays: 36_500,
    });
    await prisma.tenant.create({
      data: { id: tenantId, name: 'Retention integration', slug: `retention-${tenantId}` },
    });
    await prisma.user.create({
      data: {
        email: `${userId}@retention.solis.local`,
        id: userId,
        name: 'Retention Driver',
        passwordHash: 'integration-only',
        tenantId,
      },
    });
    await prisma.refreshToken.createMany({
      data: [
        {
          expiresAt: new Date('1999-01-01T00:00:00Z'),
          familyId: randomUUID(),
          id: oldTokenId,
          tokenHash: `retention-old-${oldTokenId}`,
          userId,
        },
        {
          expiresAt: new Date('2002-01-01T00:00:00Z'),
          familyId: randomUUID(),
          id: freshTokenId,
          tokenHash: `retention-fresh-${freshTokenId}`,
          userId,
        },
      ],
    });
  });

  afterAll(async () => {
    await prisma.retentionRun.deleteMany({ where: { id: { in: runIds } } });
    await prisma.refreshToken.deleteMany({ where: { userId } });
    await prisma.user.delete({ where: { id: userId } });
    await prisma.tenant.delete({ where: { id: tenantId } });
    await redis.client.del(
      'solis:locks:v1:retention:database',
      'solis:locks:fence:v1:retention:database',
    );
    Object.assign(environment, original);
    await redis.onModuleDestroy();
    await prisma.$disconnect();
  });

  it('dry-runs, deletes only eligible data and leaves the ledger untouched', async () => {
    const ledgerEntriesBefore = await prisma.ledgerEntry.count();
    const dryRun = await retention.run({ dryRun: true, now: new Date('2001-01-01T00:00:00Z') });
    if (dryRun.runId) runIds.push(dryRun.runId);
    expect(dryRun.matched.refresh_tokens).toBeGreaterThanOrEqual(1);
    await expect(prisma.refreshToken.findUnique({ where: { id: oldTokenId } })).resolves.not.toBeNull();

    const deleted = await retention.run({ dryRun: false, now: new Date('2001-01-01T00:00:00Z') });
    if (deleted.runId) runIds.push(deleted.runId);
    expect(deleted.deleted.refresh_tokens).toBeGreaterThanOrEqual(1);
    await expect(prisma.refreshToken.findUnique({ where: { id: oldTokenId } })).resolves.toBeNull();
    await expect(prisma.refreshToken.findUnique({ where: { id: freshTokenId } })).resolves.not.toBeNull();
    await expect(prisma.ledgerEntry.count()).resolves.toBe(ledgerEntriesBefore);
  });
});
