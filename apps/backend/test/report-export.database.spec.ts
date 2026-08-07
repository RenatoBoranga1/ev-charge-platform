import { randomUUID } from 'node:crypto';

import {
  PrismaClient,
  ReportExportFormat,
  ReportExportJobStatus,
  ReportType,
} from '@solis/database';

const databaseDescribe = process.env.RUN_DB_TESTS === 'true' ? describe : describe.skip;

databaseDescribe('ReportExportJob database integration', () => {
  const prisma = new PrismaClient();
  const tenantId = randomUUID();
  const userId = randomUUID();

  beforeAll(async () => {
    await prisma.tenant.create({
      data: { id: tenantId, name: 'Report test', slug: `report-${tenantId}` },
    });
    await prisma.user.create({
      data: {
        email: `report-${userId}@example.test`,
        id: userId,
        name: 'Report operator',
        passwordHash: 'not-used-in-this-test',
        tenantId,
      },
    });
  });

  afterAll(async () => {
    await prisma.reportExportJob.deleteMany({ where: { tenantId } });
    await prisma.user.deleteMany({ where: { id: userId } });
    await prisma.tenant.deleteMany({ where: { id: tenantId } });
    await prisma.$disconnect();
  });

  it('persists tenant-bound export metadata and lifecycle state', async () => {
    const job = await prisma.reportExportJob.create({
      data: {
        expiresAt: new Date(Date.now() + 3_600_000),
        filters: { status: 'COMPLETED' },
        format: ReportExportFormat.CSV,
        reportType: ReportType.CHARGING_SESSIONS,
        requestedByUserId: userId,
        tenantId,
      },
    });
    expect(job.status).toBe(ReportExportJobStatus.QUEUED);
    expect(job.progress).toBe(0);
    expect(job.tenantId).toBe(tenantId);
  });

  it('enforces progress bounds in PostgreSQL', async () => {
    await expect(
      prisma.reportExportJob.create({
        data: {
          expiresAt: new Date(Date.now() + 3_600_000),
          filters: {},
          format: ReportExportFormat.CSV,
          progress: 101,
          reportType: ReportType.CHARGING_SESSIONS,
          requestedByUserId: userId,
          tenantId,
        },
      }),
    ).rejects.toThrow();
  });
});
