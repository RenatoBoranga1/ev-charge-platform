import { BadRequestException } from '@nestjs/common';

import { AdminOutboxController } from '../src/admin/admin-outbox.controller';
import type { AdminOutboxService } from '../src/admin/admin-outbox.service';
import type { AdminRequest } from '../src/admin/access/admin-access';
import type { AuthUser } from '../src/auth/auth-user';
import type { CorrelatedRequest } from '../src/common/correlation-id.middleware';

describe('AdminOutboxController', () => {
  const list = jest.fn();
  const get = jest.fn();
  const retry = jest.fn();
  const discard = jest.fn();
  const controller = new AdminOutboxController({
    discard,
    get,
    list,
    retry,
  } as unknown as AdminOutboxService);
  const user: AuthUser = {
    email: 'operator@solis.test',
    principalType: 'ADMIN',
    role: 'ADMIN',
    sub: '11111111-1111-4111-8111-111111111111',
    tenantId: '22222222-2222-4222-8222-222222222222',
  };
  const request = {
    correlationId: 'correlation-1',
    header: jest.fn().mockReturnValue('jest'),
    ip: '127.0.0.1',
  } as unknown as AdminRequest & CorrelatedRequest;
  const eventId = '33333333-3333-4333-8333-333333333333';
  const input = { justification: 'Reprocessamento operacional autorizado.' };

  beforeEach(() => {
    jest.clearAllMocks();
    retry.mockResolvedValue({ id: eventId, status: 'PENDING' });
    discard.mockResolvedValue({ id: eventId, status: 'DEAD_LETTER' });
  });

  it('requires a bounded Idempotency-Key for retry and discard', () => {
    expect(() =>
      controller.retry(user, eventId, input, undefined, request),
    ).toThrow(BadRequestException);
    expect(() =>
      controller.discard(user, eventId, input, 'x'.repeat(161), request),
    ).toThrow(BadRequestException);
    expect(retry).not.toHaveBeenCalled();
    expect(discard).not.toHaveBeenCalled();
  });

  it('forwards tenant, correlation and a normalized idempotency key', async () => {
    await expect(
      controller.retry(user, eventId, input, '  retry-key  ', request),
    ).resolves.toMatchObject({ status: 'PENDING' });

    expect(retry).toHaveBeenCalledWith(
      user,
      eventId,
      input,
      'retry-key',
      {
        correlationId: 'correlation-1',
        ipAddress: '127.0.0.1',
        userAgent: 'jest',
      },
    );
  });

  it('delegates safe reads and discards', async () => {
    list.mockResolvedValue({ data: [], nextCursor: null });
    get.mockResolvedValue({ id: eventId });
    const query = { limit: 25 };

    await controller.list(user, query);
    await controller.deadLetter(user, query);
    await controller.get(user, eventId);
    await controller.discard(user, eventId, input, 'discard-key', request);

    expect(list).toHaveBeenNthCalledWith(1, user.tenantId, query);
    expect(list).toHaveBeenNthCalledWith(2, user.tenantId, query, true);
    expect(get).toHaveBeenCalledWith(user.tenantId, eventId);
    expect(discard).toHaveBeenCalledWith(
      user,
      eventId,
      input,
      'discard-key',
      expect.objectContaining({ correlationId: 'correlation-1' }),
    );
  });
});
