import { randomUUID } from 'node:crypto';

import type { JwtService } from '@nestjs/jwt';
import { M2MScope, PrismaClient } from '@solis/database';

import { AdminAuditService } from '../src/admin/audit/admin-audit.service';
import { M2MAuthService } from '../src/m2m/m2m-auth.service';
import { ServiceAccountService } from '../src/m2m/service-account.service';

const describeDatabase = process.env.RUN_DB_TESTS === 'true' ? describe : describe.skip;

describeDatabase('M2M service account database security gate', () => {
  const prisma = new PrismaClient();
  const tenantA = '20202020-2020-4020-8020-202020202020';
  const tenantB = '21212121-2121-4121-8121-212121212121';
  let adminA: string;
  let adminB: string;
  let accountA: string;
  let credentialA: string;
  let rawSecret = '';
  const signAsync = jest.fn().mockResolvedValue('database-m2m-token');
  const m2mAuth = new M2MAuthService(prisma as never, { signAsync } as unknown as JwtService);
  const service = new ServiceAccountService(
    prisma as never,
    new AdminAuditService(prisma as never),
    m2mAuth,
  );
  const context = (userId: string) => ({ correlationId: randomUUID(), userId });

  beforeAll(async () => {
    await prisma.$connect();
    const [userA, userB] = await Promise.all([
      prisma.user.findFirstOrThrow({ where: { tenantId: tenantA } }),
      prisma.user.findFirstOrThrow({ where: { tenantId: tenantB } }),
    ]);
    adminA = userA.id;
    adminB = userB.id;
    const account = await service.create(
      tenantA,
      { description: 'Cross-tenant database gate', name: `M2M gate ${randomUUID()}`, scopes: ['stations:read'] },
      context(adminA),
    );
    accountA = account.id;
    const credential = await service.createCredential(tenantA, accountA, {}, context(adminA));
    credentialA = credential.credentialId;
    rawSecret = credential.clientSecret;
  });

  afterAll(async () => {
    await prisma.auditLog.deleteMany({ where: { entityId: accountA } });
    await prisma.serviceAccount.deleteMany({ where: { id: accountA } });
    await prisma.$disconnect();
  });

  it('stores only an Argon2id derivative and never returns secret or hash in reads', async () => {
    const stored = await prisma.serviceAccountCredential.findUniqueOrThrow({
      where: { id: credentialA },
    });
    expect(stored.secretHash).toMatch(/^\$argon2id\$/);
    expect(stored.secretHash).not.toContain(rawSecret);
    const serialized = JSON.stringify(await service.get(tenantA, accountA));
    expect(serialized).not.toContain(rawSecret);
    expect(serialized).not.toContain('secretHash');
  });

  it('authenticates into tenant A and cannot elevate its assigned scopes', async () => {
    const stored = await prisma.serviceAccountCredential.findUniqueOrThrow({
      where: { id: credentialA },
    });
    await expect(
      m2mAuth.token({
        client_id: stored.clientId,
        client_secret: rawSecret,
        grant_type: 'client_credentials',
      }),
    ).resolves.toMatchObject({ scope: 'stations:read' });
    expect(signAsync).toHaveBeenCalledWith(
      expect.objectContaining({ principalType: 'SERVICE_ACCOUNT', tenantId: tenantA }),
      expect.anything(),
    );
    await expect(
      m2mAuth.token({
        client_id: stored.clientId,
        client_secret: rawSecret,
        grant_type: 'client_credentials',
        scope: 'reports:read',
      }),
    ).rejects.toThrow('Credenciais de cliente inválidas.');
  });

  it('prevents Tenant B from reading, editing, rotating, or revoking Tenant A resources', async () => {
    await expect(service.get(tenantB, accountA)).rejects.toThrow('Service Account não encontrada.');
    await expect(
      service.update(
        tenantB,
        accountA,
        { name: 'Cross-tenant mutation', version: 1 },
        context(adminB),
      ),
    ).rejects.toThrow('Service Account não encontrada.');
    await expect(
      service.createCredential(
        tenantB,
        accountA,
        { rotationParentId: credentialA },
        context(adminB),
      ),
    ).rejects.toThrow('Service Account não encontrada.');
    await expect(
      service.revokeCredential(tenantB, accountA, credentialA, context(adminB)),
    ).rejects.toThrow('Service Account não encontrada.');
  });

  it('rotates with temporary coexistence, then revokes old credential immediately', async () => {
    const rotated = await service.createCredential(
      tenantA,
      accountA,
      { revokePrevious: false, rotationParentId: credentialA },
      context(adminA),
    );
    expect(rotated.clientSecret).not.toBe(rawSecret);
    expect(await prisma.serviceAccountCredential.count({
      where: { serviceAccountId: accountA, status: 'ACTIVE' },
    })).toBe(2);
    await service.revokeCredential(tenantA, accountA, credentialA, context(adminA));
    const old = await prisma.serviceAccountCredential.findUniqueOrThrow({ where: { id: credentialA } });
    expect(old.status).toBe('REVOKED');
    await expect(
      m2mAuth.token({
        client_id: old.clientId,
        client_secret: rawSecret,
        grant_type: 'client_credentials',
      }),
    ).rejects.toThrow('Credenciais de cliente inválidas.');
  });

  it('enforces tenant ownership and credential constraints in PostgreSQL', async () => {
    const account = await prisma.serviceAccount.findUniqueOrThrow({ where: { id: accountA } });
    expect(account.tenantId).toBe(tenantA);
    expect(account.scopes).toEqual([M2MScope.STATIONS_READ]);
    await expect(
      prisma.serviceAccountCredential.create({
        data: {
          clientId: `invalid-${randomUUID()}`,
          secretHash: 'not-plaintext-but-invalid-client-id',
          serviceAccountId: accountA,
        },
      }),
    ).rejects.toBeDefined();
  });
});
