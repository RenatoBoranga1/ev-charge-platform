import {
  ChargingSessionStatus,
  Prisma,
  ReportExportFormat,
  ReportExportJobStatus,
  ReportType,
} from '@solis/database';

import { environment } from '../src/config/environment';
import { ReportExportService } from '../src/report-exports/report-export.service';

const createdAt = new Date('2026-08-07T12:00:00.000Z');
const future = new Date('2026-08-08T12:00:00.000Z');

function report(overrides: Record<string, unknown> = {}) {
  return {
    completedAt: null,
    createdAt,
    errorCode: null,
    expiresAt: future,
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

describe('ReportExportService edge cases', () => {
  const originalBatchSize = environment.reportExportBatchSize;
  const originalMaxRows = environment.reportExportMaxRows;
  const lease = { assertOwned: jest.fn() };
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
    chargingSession: { findMany: jest.fn() },
    reportExportJob: {
      create: jest.fn(),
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
  const context = { correlationId: 'correlation-edge-case' };

  beforeEach(() => {
    jest.resetAllMocks();
    environment.reportExportBatchSize = originalBatchSize;
    environment.reportExportMaxRows = originalMaxRows;
    prisma.$transaction.mockImplementation((callback: (client: typeof prisma) => unknown) =>
      Promise.resolve(callback(prisma)),
    );
    audit.record.mockResolvedValue(undefined);
    lease.assertOwned.mockResolvedValue(undefined);
    storage.append.mockResolvedValue(undefined);
    storage.create.mockResolvedValue(undefined);
    storage.remove.mockResolvedValue(undefined);
    locks.runExclusive.mockImplementation(
      async (_name: string, callback: (value: typeof lease) => Promise<boolean>) => ({
        acquired: true,
        value: await callback(lease),
      }),
    );
  });

  afterAll(() => {
    environment.reportExportBatchSize = originalBatchSize;
    environment.reportExportMaxRows = originalMaxRows;
  });

  it('paginates deterministically and rejects cross-tenant lookups', async () => {
    prisma.reportExportJob.findMany.mockResolvedValue([
      report(),
      report({ id: '44444444-4444-4444-8444-444444444444' }),
    ]);
    const page = await service.list(user.tenantId, {
      cursor: '55555555-5555-4555-8555-555555555555',
      limit: 1,
      status: ReportExportJobStatus.COMPLETED,
    });
    expect(page.data).toHaveLength(1);
    expect(page.nextCursor).toBe(report().id);
    expect(JSON.stringify(prisma.reportExportJob.findMany.mock.calls)).toContain('"skip":1');

    prisma.reportExportJob.findFirst.mockResolvedValue(null);
    await expect(service.get(user.tenantId, report().id)).rejects.toThrow(
      'Relatorio nao encontrado.',
    );
  });

  it('fails closed when optimistic cancellation loses a race', async () => {
    prisma.reportExportJob.findFirst.mockResolvedValue(
      report({ status: ReportExportJobStatus.PROCESSING }),
    );
    prisma.reportExportJob.updateMany.mockResolvedValue({ count: 0 });

    await expect(service.cancel(user, report().id, context)).rejects.toThrow(
      'Relatorio alterado concorrentemente.',
    );
  });

  it('removes partial output when a processing job is cancelled', async () => {
    const reference = `${report().id}.csv`;
    prisma.reportExportJob.findFirst.mockResolvedValue(
      report({ fileReference: reference, status: ReportExportJobStatus.PROCESSING }),
    );
    prisma.reportExportJob.updateMany.mockResolvedValue({ count: 1 });
    prisma.reportExportJob.findUniqueOrThrow.mockResolvedValue(
      report({ fileReference: reference, status: ReportExportJobStatus.CANCELLED, version: 2 }),
    );

    await service.cancel(user, report().id, context);

    expect(storage.remove).toHaveBeenCalledWith(reference);
  });

  it('returns without writing when another worker claims the queued row', async () => {
    prisma.reportExportJob.findMany.mockResolvedValue([]);
    prisma.reportExportJob.findFirst.mockResolvedValue(report());
    prisma.reportExportJob.updateMany.mockResolvedValue({ count: 0 });

    await expect(service.processNext()).resolves.toBe(false);
    expect(storage.create).not.toHaveBeenCalled();
  });

  it('honours cancellation detected after a successful claim', async () => {
    prisma.reportExportJob.findMany.mockResolvedValue([]);
    prisma.reportExportJob.findFirst.mockResolvedValue(report());
    prisma.reportExportJob.updateMany.mockResolvedValue({ count: 1 });
    prisma.reportExportJob.findUnique.mockResolvedValue({
      status: ReportExportJobStatus.CANCELLED,
    });

    await expect(service.processNext()).resolves.toBe(true);
    expect(storage.remove).toHaveBeenCalledWith(`${report().id}.csv`);
    expect(prisma.chargingSession.findMany).not.toHaveBeenCalled();
  });

  it('expires completed reports during worker recovery', async () => {
    const reference = `${report().id}.csv`;
    prisma.reportExportJob.findMany.mockResolvedValueOnce([]).mockResolvedValueOnce([
      report({
        expiresAt: new Date('2026-08-06T12:00:00.000Z'),
        fileReference: reference,
        status: ReportExportJobStatus.COMPLETED,
      }),
    ]);
    prisma.reportExportJob.updateMany.mockResolvedValue({ count: 1 });
    prisma.reportExportJob.findFirst.mockResolvedValue(null);
    storage.remove.mockRejectedValueOnce(new Error('expired cleanup unavailable'));

    await expect(service.processNext()).resolves.toBe(false);
    expect(storage.remove).toHaveBeenCalledWith(reference);
    expect(JSON.stringify(prisma.reportExportJob.updateMany.mock.calls)).toContain(
      '"status":"EXPIRED"',
    );
  });

  it('fails a job with an invalid date filter without leaving a partial file', async () => {
    prisma.reportExportJob.findMany.mockResolvedValue([]);
    prisma.reportExportJob.findFirst.mockResolvedValue(
      report({ filters: { from: 'invalid-date' } }),
    );
    prisma.reportExportJob.updateMany.mockResolvedValue({ count: 1 });

    await expect(service.processNext()).resolves.toBe(true);
    expect(storage.remove).toHaveBeenCalledWith(`${report().id}.csv`);
    expect(JSON.stringify(prisma.reportExportJob.updateMany.mock.calls)).toContain(
      '"status":"FAILED"',
    );
  });

  it('streams multiple bounded pages with escaped, decimal and nullable values', async () => {
    environment.reportExportBatchSize = 1;
    environment.reportExportMaxRows = 2;
    prisma.reportExportJob.findMany.mockResolvedValue([]);
    prisma.reportExportJob.findFirst.mockResolvedValue(
      report({
        filters: {
          from: '2026-08-01T00:00:00.000Z',
          status: 'UNKNOWN',
          to: '2026-08-31T23:59:59.000Z',
        },
      }),
    );
    prisma.reportExportJob.findUnique.mockResolvedValue({
      status: ReportExportJobStatus.PROCESSING,
    });
    prisma.reportExportJob.updateMany.mockResolvedValue({ count: 1 });
    prisma.chargingSession.findMany
      .mockResolvedValueOnce([
        {
          completedAt: null,
          connector: { code: 'CCS-"1"' },
          energyKwh: new Prisma.Decimal('12.5'),
          id: '66666666-6666-4666-8666-666666666666',
          startedAt: createdAt,
          station: { name: 'Solis "Centro"' },
          status: ChargingSessionStatus.CHARGING,
          totalAmount: new Prisma.Decimal('25'),
          user: { email: 'driver@solis.local' },
        },
      ])
      .mockResolvedValueOnce([
        {
          completedAt: createdAt,
          connector: { code: 'CCS-2' },
          energyKwh: new Prisma.Decimal('13.5'),
          id: '77777777-7777-4777-8777-777777777777',
          startedAt: createdAt,
          station: { name: 'Solis Norte' },
          status: ChargingSessionStatus.COMPLETED,
          totalAmount: new Prisma.Decimal('27'),
          user: { email: 'driver2@solis.local' },
        },
      ]);

    await expect(service.processNext()).resolves.toBe(true);

    expect(storage.append).toHaveBeenCalledTimes(2);
    expect(storage.append).toHaveBeenNthCalledWith(
      1,
      `${report().id}.csv`,
      expect.stringContaining('Solis ""Centro""'),
    );
    expect(JSON.stringify(prisma.chargingSession.findMany.mock.calls)).toContain(
      '66666666-6666-4666-8666-666666666666',
    );
  });
});
