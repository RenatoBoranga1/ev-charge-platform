import {
  ChargingSessionStatus,
  ReportExportFormat,
  ReportExportJobStatus,
  ReportType,
} from '@solis/database';

import { ReportExportService } from '../src/report-exports/report-export.service';

const createdAt = new Date('2026-08-07T12:00:00.000Z');
const expiresAt = new Date('2026-08-08T12:00:00.000Z');

function record(overrides: Record<string, unknown> = {}) {
  return {
    completedAt: null,
    createdAt,
    errorCode: null,
    expiresAt,
    failedAt: null,
    fileReference: null,
    filters: {},
    format: ReportExportFormat.CSV,
    id: '11111111-1111-4111-8111-111111111111',
    progress: 0,
    reportType: ReportType.CHARGING_SESSIONS,
    requestedByUserId: '22222222-2222-4222-8222-222222222222',
    rowCount: 0,
    startedAt: null,
    status: ReportExportJobStatus.QUEUED,
    tenantId: '33333333-3333-4333-8333-333333333333',
    version: 1,
    ...overrides,
  };
}

describe('ReportExportService', () => {
  const audit = { record: jest.fn() };
  const locks = { runExclusive: jest.fn() };
  const storage = {
    append: jest.fn(),
    create: jest.fn(),
    health: jest.fn(),
    open: jest.fn(),
    remove: jest.fn(),
  };
  const prisma = {
    $transaction: jest.fn(),
    chargingSession: {
      findMany: jest.fn(),
    },
    reportExportJob: {
      create: jest.fn(),
      health: jest.fn(),
      findFirst: jest.fn(),
      findMany: jest.fn(),
      findUnique: jest.fn(),
      findUniqueOrThrow: jest.fn(),
      updateMany: jest.fn(),
    },
  };
  const service = new ReportExportService(
    prisma as never,
    locks as never,
    storage,
    audit as never,
    { assertWithinTransaction: jest.fn() } as never,
  );
  const user = {
    email: 'admin@solis.local',
    principalType: 'ADMIN' as const,
    role: 'ADMIN',
    sub: '22222222-2222-4222-8222-222222222222',
    tenantId: '33333333-3333-4333-8333-333333333333',
  };
  const context = { correlationId: 'correlation-test' };

  beforeEach(() => {
    jest.useFakeTimers().setSystemTime(createdAt);
    jest.resetAllMocks();
    prisma.$transaction.mockImplementation((callback: (client: typeof prisma) => unknown) =>
      Promise.resolve(callback(prisma)),
    );
    audit.record.mockResolvedValue(undefined);
    storage.append.mockResolvedValue(undefined);
    storage.create.mockResolvedValue(undefined);
    storage.remove.mockResolvedValue(undefined);
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('queues a tenant-bound job and never exposes its file reference', async () => {
    prisma.reportExportJob.create.mockResolvedValue(record());
    const result = await service.create(
      user,
      { filters: { status: 'COMPLETED' }, format: 'CSV', reportType: 'CHARGING_SESSIONS' },
      context,
    );
    expect(prisma.reportExportJob.create).toHaveBeenCalledTimes(1);
    expect(result.fileReference).toBeUndefined();
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'REPORT_EXPORT_QUEUED', tenantId: user.tenantId }),
      prisma,
    );
  });

  it('scopes list queries to the current tenant', async () => {
    prisma.reportExportJob.findMany.mockResolvedValue([record()]);
    await service.list(user.tenantId, { limit: 25 });
    expect(prisma.reportExportJob.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { status: undefined, tenantId: user.tenantId } }),
    );
  });

  it('uses optimistic locking when cancelling a queued job', async () => {
    prisma.reportExportJob.findFirst.mockResolvedValue(record());
    prisma.reportExportJob.updateMany.mockResolvedValue({ count: 1 });
    prisma.reportExportJob.findUniqueOrThrow.mockResolvedValue(
      record({ status: ReportExportJobStatus.CANCELLED, version: 2 }),
    );
    const result = await service.cancel(user, record().id, context);
    expect(prisma.reportExportJob.updateMany).toHaveBeenCalledTimes(1);
    expect(result.status).toBe(ReportExportJobStatus.CANCELLED);
  });
  it('downloads only completed, unexpired tenant reports and audits access', async () => {
    const stream = { readable: true };
    prisma.reportExportJob.findFirst.mockResolvedValue(
      record({
        completedAt: createdAt,
        fileReference: `${record().id}.csv`,
        status: ReportExportJobStatus.COMPLETED,
      }),
    );
    storage.open.mockReturnValue(stream);

    const result = await service.download(user, record().id, context);

    expect(result.filename).toContain(record().id);
    expect(result.stream).toBe(stream);
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'REPORT_EXPORT_DOWNLOADED', tenantId: user.tenantId }),
    );
  });

  it('expires completed files before allowing a stale download', async () => {
    prisma.reportExportJob.findFirst.mockResolvedValue(
      record({
        expiresAt: new Date('2026-08-06T12:00:00.000Z'),
        fileReference: `${record().id}.csv`,
        status: ReportExportJobStatus.COMPLETED,
      }),
    );
    prisma.reportExportJob.updateMany.mockResolvedValue({ count: 1 });

    await expect(service.download(user, record().id, context)).rejects.toThrow(
      'O arquivo do relatorio expirou.',
    );
    expect(storage.remove).toHaveBeenCalledWith(`${record().id}.csv`);
    expect(JSON.stringify(prisma.reportExportJob.updateMany.mock.calls)).toContain(
      '"status":"EXPIRED"',
    );
  });

  it('rejects downloads and cancellation for terminal jobs', async () => {
    prisma.reportExportJob.findFirst.mockResolvedValue(
      record({ status: ReportExportJobStatus.FAILED }),
    );
    await expect(service.download(user, record().id, context)).rejects.toThrow(
      'O relatorio ainda nao esta disponivel.',
    );
    await expect(service.cancel(user, record().id, context)).rejects.toThrow(
      'Somente relatorios pendentes podem ser cancelados.',
    );
  });

  it('recovers abandoned jobs and processes a queued report in bounded batches', async () => {
    const queued = record({ filters: { status: 'COMPLETED' } });
    const lease = { assertOwned: jest.fn().mockResolvedValue(undefined) };
    prisma.reportExportJob.findMany
      .mockResolvedValueOnce([{ id: '44444444-4444-4444-8444-444444444444' }])
      .mockResolvedValueOnce([]);
    prisma.reportExportJob.findFirst.mockResolvedValue(queued);
    prisma.reportExportJob.findUnique.mockResolvedValue({
      status: ReportExportJobStatus.PROCESSING,
    });
    prisma.reportExportJob.updateMany.mockResolvedValue({ count: 1 });
    prisma.chargingSession.findMany.mockResolvedValue([
      {
        completedAt: createdAt,
        connector: { code: 'CCS-1' },
        energyKwh: 12.5,
        id: '55555555-5555-4555-8555-555555555555',
        startedAt: createdAt,
        station: { name: 'Solis Centro' },
        status: ChargingSessionStatus.COMPLETED,
        totalAmount: 25,
        user: { email: 'driver@solis.local' },
      },
    ]);
    locks.runExclusive.mockImplementation(
      async (_name: string, callback: (value: typeof lease) => Promise<boolean>) => ({
        acquired: true,
        value: await callback(lease),
      }),
    );

    await expect(service.processNext()).resolves.toBe(true);

    expect(storage.remove).toHaveBeenCalledWith('44444444-4444-4444-8444-444444444444.csv');
    expect(storage.create).toHaveBeenCalledWith(`${queued.id}.csv`, expect.stringContaining('id'));
    expect(storage.append).toHaveBeenCalledWith(
      `${queued.id}.csv`,
      expect.stringContaining('Solis Centro'),
    );
    expect(lease.assertOwned).toHaveBeenCalled();
    expect(JSON.stringify(prisma.reportExportJob.updateMany.mock.calls)).toContain(
      '"status":"COMPLETED"',
    );
  });

  it('marks a claimed report as failed and removes partial output', async () => {
    const queued = record();
    const lease = { assertOwned: jest.fn().mockResolvedValue(undefined) };
    prisma.reportExportJob.findMany.mockResolvedValue([]);
    prisma.reportExportJob.findFirst.mockResolvedValue(queued);
    prisma.reportExportJob.updateMany.mockResolvedValue({ count: 1 });
    storage.create.mockRejectedValueOnce(new Error('disk unavailable'));
    storage.remove.mockRejectedValueOnce(new Error('cleanup unavailable'));
    locks.runExclusive.mockImplementation(
      async (_name: string, callback: (value: typeof lease) => Promise<boolean>) => ({
        acquired: true,
        value: await callback(lease),
      }),
    );

    await expect(service.processNext()).resolves.toBe(true);

    expect(storage.remove).toHaveBeenCalledWith(`${queued.id}.csv`);
    expect(JSON.stringify(prisma.reportExportJob.updateMany.mock.calls)).toContain(
      '"status":"FAILED"',
    );
  });

  it('returns false when another worker owns the lock', async () => {
    prisma.reportExportJob.findMany.mockResolvedValue([]);
    locks.runExclusive.mockResolvedValue({ acquired: false });

    await expect(service.processNext()).resolves.toBe(false);
  });
});
