import { randomUUID } from 'node:crypto';
import { SupportTicketCategory, SupportTicketPriority, UserRole } from '@solis/database';

import type { AuthUser } from '../src/auth/auth-user';
import { PrismaService } from '../src/database/prisma.service';
import { DomainEventPublisher } from '../src/outbox/domain-event-publisher';
import { SupportService } from '../src/support/support.service';

const describeDatabase = process.env.RUN_DB_TESTS === 'true' ? describe : describe.skip;

describeDatabase('support database integration', () => {
  const prisma = new PrismaService();
  const outbox = { publish: jest.fn().mockResolvedValue(undefined) } as unknown as DomainEventPublisher;
  const service = new SupportService(prisma, outbox);
  const tenantId = '20202020-2020-4020-8020-202020202020';
  const driverId = randomUUID();
  const operatorId = randomUUID();
  const driver: AuthUser = { email: 'driver@phase8.local', principalType: 'USER', role: 'DRIVER', sub: driverId, tenantId };
  const operator: AuthUser = { email: 'operator@phase8.local', principalType: 'USER', role: 'OPERATOR', sub: operatorId, tenantId };
  const ticketIds: string[] = [];

  beforeAll(async () => {
    await prisma.$connect();
    await prisma.user.createMany({
      data: [
        { email: `phase8-support-driver-${driverId}@solis.local`, id: driverId, name: 'Driver Phase Eight', passwordHash: 'integration-only', role: UserRole.DRIVER, tenantId },
        { email: `phase8-support-operator-${operatorId}@solis.local`, id: operatorId, name: 'Operator Phase Eight', passwordHash: 'integration-only', role: UserRole.OPERATOR, tenantId },
      ],
    });
  });

  afterEach(async () => {
    await prisma.auditLog.deleteMany({ where: { entityId: { in: ticketIds } } });
    await prisma.supportTicket.deleteMany({ where: { id: { in: ticketIds } } });
    ticketIds.length = 0;
  });

  afterAll(async () => {
    await prisma.user.deleteMany({ where: { id: { in: [driverId, operatorId] } } });
    await prisma.$disconnect();
  });

  it('creates an SLA-backed ticket and hides internal notes from the driver', async () => {
    const created = await service.create(
      {
        category: SupportTicketCategory.CHARGING,
        message: 'O conector nao liberou o cabo.',
        priority: SupportTicketPriority.URGENT,
        subject: 'Cabo bloqueado',
      },
      driver,
      randomUUID(),
    );
    ticketIds.push(created.id);
    await service.addAdminMessage(
      created.id,
      'Validar logs OCPP antes do contato.',
      true,
      operator,
      randomUUID(),
    );
    const driverView = await service.getForDriver(created.id, driver);
    const adminView = await service.getForAdmin(created.id, tenantId);
    expect(driverView.referenceCode).toMatch(/^SOL-\d{4}-[A-F0-9]{8}$/);
    expect(driverView.messages).toHaveLength(1);
    expect(adminView.messages).toHaveLength(2);
    expect(new Date(created.sla.resolutionAt).getTime() - new Date(created.createdAt).getTime()).toBeLessThanOrEqual(4 * 3_600_000 + 1_000);
  });
});
