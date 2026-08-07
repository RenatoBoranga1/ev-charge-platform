import { RetentionRunStatus } from '@solis/database';

import { environment } from '../src/config/environment';
import type {
  DistributedLockLease,
  DistributedLockOptions,
  DistributedLockResult,
} from '../src/distributed/distributed-lock.service';
import { RetentionService } from '../src/retention/retention.service';

function delegate() {
  return {
    count: jest.fn().mockResolvedValue(0),
    deleteMany: jest.fn().mockResolvedValue({ count: 0 }),
    findMany: jest.fn().mockResolvedValue([]),
  };
}

function fixture() {
  const lease = {
    assertOwned: jest.fn().mockResolvedValue(undefined),
    fencingToken: '7',
    name: 'retention:database',
    owner: 'instance:test',
  };
  const retentionRunCreate = jest
    .fn<Promise<{ id: string }>, [unknown]>()
    .mockResolvedValue({ id: 'run-1' });
  const retentionRunUpdate = jest
    .fn<Promise<{ id: string }>, [unknown]>()
    .mockResolvedValue({ id: 'run-1' });
  const prisma = {
    auditLog: delegate(),
    meterValue: delegate(),
    ocppMessage: delegate(),
    operatorMembership: delegate(),
    outboxEvent: delegate(),
    paymentWebhookEvent: delegate(),
    refreshToken: delegate(),
    retentionRun: {
      create: retentionRunCreate,
      update: retentionRunUpdate,
    },
  };
  type Operation = (lease: DistributedLockLease) => Promise<unknown>;
  const runExclusive = jest.fn<
    Promise<DistributedLockResult<unknown>>,
    [string, Operation, DistributedLockOptions]
  >(async (_name, operation) => ({
    acquired: true,
    fencingToken: lease.fencingToken,
    value: await operation(lease),
  }));
  const locks = { runExclusive };
  return { lease, locks, prisma, service: new RetentionService(prisma as never, locks as never) };
}

describe('RetentionService', () => {
  const original = {
    retentionAuditLogDays: environment.retentionAuditLogDays,
    retentionBatchPauseMs: environment.retentionBatchPauseMs,
    retentionBatchSize: environment.retentionBatchSize,
    retentionDlqDays: environment.retentionDlqDays,
    retentionDryRun: environment.retentionDryRun,
    retentionMaxBatchesPerRun: environment.retentionMaxBatchesPerRun,
  };

  beforeEach(() => {
    environment.retentionAuditLogDays = 0;
    environment.retentionBatchPauseMs = 0;
    environment.retentionBatchSize = 2;
    environment.retentionDlqDays = 0;
    environment.retentionDryRun = true;
    environment.retentionMaxBatchesPerRun = 3;
  });

  afterEach(() => {
    Object.assign(environment, original);
  });

  it('records a dry run without deleting data and keeps audit and DLQ indefinitely by default', async () => {
    const { lease, prisma, service } = fixture();
    prisma.refreshToken.count.mockResolvedValue(4);

    const result = await service.run({ dryRun: true, now: new Date('2026-08-07T00:00:00Z') });

    expect(result).toMatchObject({ dryRun: true, locked: false, runId: 'run-1' });
    expect(result.matched.refresh_tokens).toBe(4);
    expect(result.matched.audit_logs).toBe(0);
    expect(result.matched.outbox_dlq).toBe(0);
    expect(prisma.refreshToken.deleteMany).not.toHaveBeenCalled();
    expect(prisma.auditLog.count).not.toHaveBeenCalled();
    expect(prisma.outboxEvent.count).toHaveBeenCalledTimes(1);
    const completion = prisma.retentionRun.update.mock.calls.at(-1)?.[0] as {
      data: { status: RetentionRunStatus };
    };
    expect(completion.data.status).toBe(RetentionRunStatus.COMPLETED);
    expect(lease.assertOwned).toHaveBeenCalled();
  });

  it('deletes in bounded batches and never accesses ledger delegates', async () => {
    const { prisma, service } = fixture();
    prisma.refreshToken.count.mockResolvedValue(3);
    prisma.refreshToken.findMany
      .mockResolvedValueOnce([{ id: 'token-1' }, { id: 'token-2' }])
      .mockResolvedValueOnce([{ id: 'token-3' }]);
    prisma.refreshToken.deleteMany
      .mockResolvedValueOnce({ count: 2 })
      .mockResolvedValueOnce({ count: 1 });

    const result = await service.run({ dryRun: false });

    expect(result.deleted.refresh_tokens).toBe(3);
    expect(prisma.refreshToken.findMany).toHaveBeenCalledTimes(2);
    expect(prisma.refreshToken.deleteMany).toHaveBeenCalledTimes(2);
    expect('ledgerEntry' in prisma).toBe(false);
    expect('ledgerTransaction' in prisma).toBe(false);
  });

  it('applies every approved category policy through bounded selectors', async () => {
    environment.retentionAuditLogDays = 365;
    environment.retentionDlqDays = 365;
    const { prisma, service } = fixture();
    for (const category of [
      prisma.refreshToken,
      prisma.ocppMessage,
      prisma.meterValue,
      prisma.paymentWebhookEvent,
      prisma.operatorMembership,
      prisma.auditLog,
    ]) {
      category.count.mockResolvedValue(1);
      category.findMany.mockResolvedValue([{ id: 'eligible-id' }]);
      category.deleteMany.mockResolvedValue({ count: 1 });
    }
    prisma.outboxEvent.count.mockResolvedValue(1);
    prisma.outboxEvent.findMany
      .mockResolvedValueOnce([{ id: 'published-id' }])
      .mockResolvedValueOnce([{ id: 'discarded-dlq-id' }]);
    prisma.outboxEvent.deleteMany.mockResolvedValue({ count: 1 });

    const result = await service.run({ dryRun: false });

    expect(result.deleted).toEqual({
      audit_logs: 1,
      expired_invitations: 1,
      meter_values: 1,
      ocpp_messages: 1,
      outbox_dlq: 1,
      outbox_published: 1,
      refresh_tokens: 1,
      webhook_events: 1,
    });
    expect(prisma.outboxEvent.deleteMany).toHaveBeenCalledTimes(2);
  });
  it('reports lock contention without creating an audit run', async () => {
    const { locks, prisma, service } = fixture();
    locks.runExclusive.mockResolvedValueOnce({ acquired: false });

    await expect(service.run()).resolves.toMatchObject({ locked: true });
    expect(prisma.retentionRun.create).not.toHaveBeenCalled();
  });

  it('persists a sanitized failure outcome before propagating the error', async () => {
    const { prisma, service } = fixture();
    prisma.refreshToken.count.mockRejectedValueOnce(new Error('database unavailable'));

    await expect(service.run()).rejects.toThrow('database unavailable');
    const failure = prisma.retentionRun.update.mock.calls.at(-1)?.[0] as {
      data: { failureReason: string; status: RetentionRunStatus };
    };
    expect(failure.data).toMatchObject({
      failureReason: 'Error',
      status: RetentionRunStatus.FAILED,
    });
  });
});
