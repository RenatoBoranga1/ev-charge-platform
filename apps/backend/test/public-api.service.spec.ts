import { ConflictException } from '@nestjs/common';

import { PublicApiService } from '../src/public-api/public-api.service';

describe('PublicApiService command idempotency', () => {
  const request = {
    m2m: {
      credentialId: '22222222-2222-4222-8222-222222222222',
      principalType: 'SERVICE_ACCOUNT' as const,
      scopes: ['sessions:write'] as const,
      sub: '11111111-1111-4111-8111-111111111111',
      tenantId: '20202020-2020-4020-8020-202020202020',
    },
  };
  const input = {
    chargingSessionId: '33333333-3333-4333-8333-333333333333',
    reason: 'Integration command proof',
    type: 'REMOTE_STOP' as const,
  };

  function service(replay: { id: string; requestHash: string }) {
    const findFirst = jest.fn().mockResolvedValue({ id: input.chargingSessionId });
    const findUnique = jest.fn().mockResolvedValue(replay);
    return {
      api: new PublicApiService(
        {
          chargingSession: { findFirst },
          remoteCommand: { findUnique },
        } as never,
        { publish: jest.fn() },
        { start: jest.fn(), stop: jest.fn() } as never,
      ),
      findUnique,
    };
  }

  it('replays the persisted command without executing charging twice', async () => {
    const crypto = await import('node:crypto');
    const requestHash = crypto
      .createHash('sha256')
      .update(JSON.stringify(input))
      .digest('hex');
    const replay = { id: '44444444-4444-4444-8444-444444444444', requestHash };
    const { api } = service(replay);
    await expect(
      api.command(request as never, 'same-key', input, {
        correlationId: 'correlation-a',
      }),
    ).resolves.toEqual(replay);
  });

  it('rejects reuse of the same key with a different payload', async () => {
    const { api } = service({ id: 'command-a', requestHash: 'different' });
    await expect(
      api.command(request as never, 'same-key', input, {
        correlationId: 'correlation-a',
      }),
    ).rejects.toBeInstanceOf(ConflictException);
  });
});
