import { createHash, randomUUID } from 'node:crypto';

import {
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { OutboxStatus, UserRole } from '@solis/database';

import { AdminOutboxService } from '../src/admin/admin-outbox.service';
import { AdminAuditService } from '../src/admin/audit/admin-audit.service';
import type { AuthUser } from '../src/auth/auth-user';
import { PrismaService } from '../src/database/prisma.service';

const describeDatabase = process.env.RUN_DB_TESTS === 'true' ? describe : describe.skip;

describeDatabase('AdminOutboxService persistence and idempotency', () => {
  const prisma = new PrismaService();
  const audit = new AdminAuditService(prisma);
  const service = new AdminOutboxService(prisma, audit);
  const tenantId = randomUUID();
  const userId = randomUUID();
  const user: AuthUser = {
    email: 'operator@outbox.test',
    principalType: 'ADMIN',
    role: UserRole.ADMIN,
    sub: userId,
    tenantId,
  };
  const context = {
    correlationId: 'admin-outbox-test',
    ipAddress: '127.0.0.1',
    userAgent: 'jest',
  };

  beforeAll(async () => {
    await prisma.$connect();
    await prisma.tenant.create({
      data: {
        id: tenantId,
        name: 'Admin Outbox Integration',
        slug: `admin-outbox-${tenantId}`,
      },
    });
    await prisma.user.create({
      data: {
        email: user.email,
        id: userId,
        name: 'Outbox Operator',
        passwordHash: 'not-a-real-login-hash',
        role: UserRole.ADMIN,
        tenantId,
      },
    });
  });

  beforeEach(async () => {
    await prisma.outboxAdminRequest.deleteMany({ where: { tenantId } });
    await prisma.auditLog.deleteMany({ where: { tenantId } });
    await prisma.outboxEvent.deleteMany({ where: { tenantId } });
  });

  afterAll(async () => {
    await prisma.outboxAdminRequest.deleteMany({ where: { tenantId } });
    await prisma.auditLog.deleteMany({ where: { tenantId } });
    await prisma.outboxEvent.deleteMany({ where: { tenantId } });
    await prisma.user.delete({ where: { id: userId } });
    await prisma.tenant.delete({ where: { id: tenantId } });
    await prisma.$disconnect();
  });

  function deadLetter(overrides: Record<string, unknown> = {}) {
    return prisma.outboxEvent.create({
      data: {
        aggregateId: randomUUID(),
        aggregateType: 'ChargingSession',
        attempts: 8,
        availableAt: new Date('2026-08-05T12:00:00.000Z'),
        eventType: 'ChargingSessionFailed',
        lastError: 'ProviderUnavailableError',
        occurredAt: new Date('2026-08-05T12:00:00.000Z'),
        payload: { secret: 'must-never-be-returned', status: 'FAILED' },
        status: OutboxStatus.DEAD_LETTER,
        tenantId,
        ...overrides,
      },
    });
  }

  it('lists and consults metadata without exposing the event payload', async () => {
    const event = await deadLetter();

    const page = await service.list(
      tenantId,
      { limit: 25, status: OutboxStatus.DEAD_LETTER },
      true,
    );
    const detail = await service.get(tenantId, event.id);

    expect(page.data).toHaveLength(1);
    expect(page.data[0]).toMatchObject({
      attempts: 8,
      id: event.id,
      lastError: 'ProviderUnavailableError',
      status: OutboxStatus.DEAD_LETTER,
    });
    expect(page.nextCursor).toBeNull();
    expect(JSON.stringify({ detail, page })).not.toContain('must-never-be-returned');
    expect(detail).not.toHaveProperty('payload');
    await expect(service.get(randomUUID(), event.id)).rejects.toThrow(NotFoundException);
  });

  it('paginates deterministically and accepts a cursor', async () => {
    const older = await deadLetter({
      occurredAt: new Date('2026-08-05T11:00:00.000Z'),
    });
    const newer = await deadLetter({
      occurredAt: new Date('2026-08-05T12:00:00.000Z'),
    });

    const first = await service.list(tenantId, { limit: 1 });
    const second = await service.list(tenantId, {
      cursor: first.nextCursor ?? undefined,
      limit: 1,
    });

    expect(first).toMatchObject({
      data: [expect.objectContaining({ id: newer.id })],
      nextCursor: newer.id,
    });
    expect(second).toMatchObject({
      data: [expect.objectContaining({ id: older.id })],
      nextCursor: null,
    });
  });

  it('rejects retry for an unknown tenant-scoped event', async () => {
    await expect(
      service.retry(
        user,
        randomUUID(),
        { justification: 'Evento inexistente nao pode ser reprocessado.' },
        'missing-event',
        context,
      ),
    ).rejects.toThrow(NotFoundException);
  });

  it('rejects a corrupted stored idempotency result', async () => {
    const event = await deadLetter();
    const justification = 'Validacao de resultado idempotente persistido.';
    const idempotencyKey = 'corrupt-result';
    const requestHash = createHash('sha256')
      .update(
        JSON.stringify({
          action: 'RETRY',
          eventId: event.id,
          justification,
        }),
      )
      .digest('hex');
    await prisma.outboxAdminRequest.create({
      data: {
        action: 'RETRY',
        actorId: userId,
        idempotencyKey,
        outboxEventId: event.id,
        requestHash,
        result: 'corrupted',
        tenantId,
      },
    });

    await expect(
      service.retry(
        user,
        event.id,
        { justification },
        idempotencyKey,
        context,
      ),
    ).rejects.toThrow('Resultado idempotente Outbox invalido');
  });

  it('retries once under concurrent duplicate requests and audits the action once', async () => {
    const event = await deadLetter();
    const input = { justification: 'Reprocessar apos restauracao confirmada do broker.' };

    const results = await Promise.all([
      service.retry(user, event.id, input, 'retry-once', context),
      service.retry(user, event.id, input, 'retry-once', context),
    ]);

    expect(results[0]).toEqual(results[1]);
    expect(results[0]).toMatchObject({
      attempts: 0,
      lastError: null,
      status: OutboxStatus.PENDING,
    });
    await expect(
      prisma.outboxAdminRequest.count({ where: { tenantId } }),
    ).resolves.toBe(1);
    await expect(
      prisma.auditLog.count({
        where: { action: 'OUTBOX_RETRY', tenantId },
      }),
    ).resolves.toBe(1);
  });

  it('rejects an idempotency key reused with a different request', async () => {
    const event = await deadLetter();
    await service.retry(
      user,
      event.id,
      { justification: 'Primeira tentativa operacional autorizada.' },
      'same-key',
      context,
    );

    await expect(
      service.retry(
        user,
        event.id,
        { justification: 'Outra justificativa para a mesma chave.' },
        'same-key',
        context,
      ),
    ).rejects.toThrow(ConflictException);
  });

  it('rejects the same idempotency key for another action or event', async () => {
    const first = await deadLetter();
    const second = await deadLetter();
    const input = { justification: 'Operacao original aprovada para este evento.' };
    await service.retry(user, first.id, input, 'bound-key', context);

    await expect(
      service.discard(user, first.id, input, 'bound-key', context),
    ).rejects.toThrow(ConflictException);
    await expect(
      service.retry(user, second.id, input, 'bound-key', context),
    ).rejects.toThrow(ConflictException);
  });

  it('discards with justification, preserves failure metadata and blocks retry', async () => {
    const event = await deadLetter();

    const discarded = await service.discard(
      user,
      event.id,
      { justification: 'Evento invalido confirmado pelo responsavel do dominio.' },
      'discard-once',
      context,
    );

    expect(discarded).toMatchObject({
      discardReason: 'Evento invalido confirmado pelo responsavel do dominio.',
      discardedBy: userId,
      lastError: 'ProviderUnavailableError',
      status: OutboxStatus.DEAD_LETTER,
    });
    expect(discarded.discardedAt).toEqual(expect.any(String));
    await expect(
      service.retry(
        user,
        event.id,
        { justification: 'Tentativa proibida depois do descarte definitivo.' },
        'retry-discarded',
        context,
      ),
    ).rejects.toThrow('ja foi descartado');
    await expect(
      prisma.auditLog.count({
        where: { action: 'OUTBOX_DISCARD', tenantId },
      }),
    ).resolves.toBe(1);
  });

  it('rejects retry for events that are not in dead letter', async () => {
    const event = await deadLetter({ status: OutboxStatus.PENDING });

    await expect(
      service.retry(
        user,
        event.id,
        { justification: 'Estado incorreto para reprocessamento manual.' },
        'invalid-state',
        context,
      ),
    ).rejects.toThrow('exige um evento em DEAD_LETTER');
  });
});
