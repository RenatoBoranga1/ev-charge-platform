import { randomUUID } from 'node:crypto';

import {
  ChargingSessionStatus,
  OutboxStatus,
  PrismaClient,
  ReportExportFormat,
  ReportExportJobStatus,
  ReportType,
} from '@solis/database';

const describeDatabase =
  process.env.RUN_DB_TESTS === 'true' ? describe : describe.skip;

describeDatabase('Enterprise cross-tenant security gate', () => {
  const prisma = new PrismaClient();
  const tenantA = '20202020-2020-4020-8020-202020202020';
  const tenantB = '21212121-2121-4121-8121-212121212121';
  const matrixOutboxId = '21212121-0017-4000-8000-000000000017';
  const matrixReportId = '21212121-0016-4000-8000-000000000016';
  const b = {
    chargePoint: '21212121-0003-4000-8000-000000000003',
    connector: '21212121-0005-4000-8000-000000000005',
    evse: '21212121-0004-4000-8000-000000000004',
    station: '21212121-0002-4000-8000-000000000002',
    tariff: '21212121-0006-4000-8000-000000000006',
    user: '21212121-0000-4000-8000-000000000000',
    vehicle: '21212121-0007-4000-8000-000000000007',
  };

  beforeAll(async () => {
    await prisma.$connect();
    await prisma.reportExportJob.upsert({
      where: { id: matrixReportId },
      update: { tenantId: tenantB },
      create: {
        expiresAt: new Date('2099-01-01T00:00:00.000Z'),
        filters: {},
        format: ReportExportFormat.CSV,
        id: matrixReportId,
        reportType: ReportType.CHARGING_SESSIONS,
        requestedByUserId: b.user,
        status: ReportExportJobStatus.COMPLETED,
        tenantId: tenantB,
      },
    });
    await prisma.outboxEvent.upsert({
      where: { id: matrixOutboxId },
      update: { tenantId: tenantB },
      create: {
        aggregateId: b.station,
        aggregateType: 'Station',
        eventType: 'EnterpriseMatrixEvent',
        id: matrixOutboxId,
        payload: { marker: 'TENANT_B_ONLY' },
        status: OutboxStatus.PUBLISHED,
        tenantId: tenantB,
      },
    });
  });
  afterAll(async () => {
    await prisma.outboxEvent.deleteMany({ where: { id: matrixOutboxId } });
    await prisma.reportExportJob.deleteMany({ where: { id: matrixReportId } });
    await prisma.user.deleteMany({ where: { email: 'shared-cross-tenant@solis.test' } });
    await prisma.chargingSession.deleteMany({
      where: { idempotencyKey: { startsWith: 'enterprise-cross-tenant-' } },
    });
    await prisma.$disconnect();
  });

  it('seeds two isolated active companies and exact custom domains', async () => {
    const tenants = await prisma.tenant.findMany({
      include: { domains: { where: { deletedAt: null, status: 'ACTIVE' } } },
      where: { id: { in: [tenantA, tenantB] }, status: 'ACTIVE' },
    });
    expect(tenants).toHaveLength(2);
    expect(tenants.flatMap((tenant) => tenant.domains.map((item) => item.hostname)))
      .toEqual(expect.arrayContaining(['app.solis.local', 'enterprise-b.solis.local']));
  });

  it('keeps branding, feature flags and quotas isolated by tenant', async () => {
    const [configurationA, configurationB, crossTenantBranding] = await Promise.all([
      prisma.tenant.findUnique({
        include: { branding: true, featureFlags: true, quotas: true },
        where: { id: tenantA },
      }),
      prisma.tenant.findUnique({
        include: { branding: true, featureFlags: true, quotas: true },
        where: { id: tenantB },
      }),
      prisma.tenantBranding.findFirst({
        where: { commercialName: 'Enterprise B Energia', tenantId: tenantA },
      }),
    ]);
    expect(configurationA?.branding?.commercialName).toBe('Solis Plataformas');
    expect(configurationB?.branding?.commercialName).toBe('Enterprise B Energia');
    expect(configurationA?.featureFlags).toHaveLength(8);
    expect(configurationB?.quotas).toHaveLength(8);
    expect(crossTenantBranding).toBeNull();
  });

  it('permits the same normalized login only inside separate tenant namespaces', async () => {
    const email = 'shared-cross-tenant@solis.test';
    await prisma.user.createMany({
      data: [tenantA, tenantB].map((tenantId) => ({
        email,
        id: randomUUID(),
        name: `Shared ${tenantId}`,
        passwordHash: 'test-only',
        tenantId,
      })),
    });
    expect(await prisma.user.count({ where: { email } })).toBe(2);
  });

  it('never returns a station, vehicle, reservation, payment or notification across tenant scope', async () => {
    const resources = await Promise.all([
      prisma.station.findFirst({ where: { id: b.station, tenantId: tenantA } }),
      prisma.vehicle.findFirst({ where: { id: b.vehicle, user: { tenantId: tenantA } } }),
      prisma.reservation.findFirst({ where: { id: '21212121-0008-4000-8000-000000000008', tenantId: tenantA } }),
      prisma.paymentIntent.findFirst({ where: { id: '21212121-0011-4000-8000-000000000011', tenantId: tenantA } }),
      prisma.notification.findFirst({ where: { id: '21212121-0012-4000-8000-000000000012', tenantId: tenantA } }),
      prisma.supportTicket.findFirst({ where: { id: '21212121-0013-4000-8000-000000000013', tenantId: tenantA } }),
      prisma.smartRecommendationEvent.findFirst({ where: { id: '21212121-0014-4000-8000-000000000014', tenantId: tenantA } }),
      prisma.smartPredictionSnapshot.findFirst({ where: { id: '21212121-0015-4000-8000-000000000015', tenantId: tenantA } }),
      prisma.reportExportJob.findFirst({ where: { id: matrixReportId, tenantId: tenantA } }),
      prisma.outboxEvent.findFirst({ where: { id: matrixOutboxId, tenantId: tenantA } }),
    ]);
    expect(resources).toEqual(Array.from({ length: 10 }, () => null));
  });

  it('rejects a charging-session graph assembled from two tenants', async () => {
    await expect(
      prisma.chargingSession.create({
        data: {
          chargePointId: b.chargePoint,
          connectorId: b.connector,
          evseId: b.evse,
          idempotencyKey: 'enterprise-cross-tenant-session',
          stationId: b.station,
          status: ChargingSessionStatus.PENDING,
          tariffId: b.tariff,
          tariffSnapshot: { currency: 'BRL', pricePerKwh: 1 },
          tenantId: tenantA,
          userId: b.user,
          vehicleId: b.vehicle,
        },
      }),
    ).rejects.toBeDefined();
  });

  it('rejects an OCPP message labelled with another tenant', async () => {
    await expect(
      prisma.ocppMessage.create({
        data: {
          action: 'Heartbeat',
          chargePointId: b.chargePoint,
          correlationId: randomUUID(),
          direction: 'CHARGE_POINT_TO_CSMS',
          tenantId: tenantA,
          uniqueId: `enterprise-cross-${randomUUID()}`,
        },
      }),
    ).rejects.toBeDefined();
  });
});
