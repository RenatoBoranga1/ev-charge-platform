import { UnauthorizedException } from '@nestjs/common';
import type { JwtService } from '@nestjs/jwt';
import { M2MScope as DatabaseM2MScope } from '@solis/database';

import { M2MAuthService } from '../src/m2m/m2m-auth.service';

describe('M2MAuthService', () => {
  const findUnique = jest.fn();
  const credentialUpdate = jest.fn();
  const accountUpdate = jest.fn();
  const transaction = jest.fn(async (operations: Promise<unknown>[]) => Promise.all(operations));
  const signAsync = jest.fn();
  const service = new M2MAuthService(
    {
      $transaction: transaction,
      serviceAccount: { update: accountUpdate },
      serviceAccountCredential: { findUnique, update: credentialUpdate },
    } as never,
    { signAsync } as unknown as JwtService,
  );

  beforeEach(() => {
    findUnique.mockReset();
    credentialUpdate.mockReset().mockResolvedValue({});
    accountUpdate.mockReset().mockResolvedValue({});
    transaction.mockClear();
    signAsync.mockReset().mockResolvedValue('signed-m2m-token');
  });

  async function activeCredential() {
    const { clientSecret } = service.generateCredential();
    return {
      clientSecret,
      record: {
        expiresAt: null,
        id: 'credential-1',
        revokedAt: null,
        secretHash: await service.hashSecret(clientSecret),
        serviceAccount: {
          revokedAt: null,
          scopes: [DatabaseM2MScope.STATIONS_READ, DatabaseM2MScope.REPORTS_READ],
          status: 'ACTIVE',
          tenant: { deletedAt: null, slug: 'solis', status: 'ACTIVE' },
          tenantId: 'tenant-1',
        },
        serviceAccountId: 'account-1',
        status: 'ACTIVE',
      },
    };
  }

  it('emits a short tenant-bound token with only effective scopes', async () => {
    const { clientSecret, record } = await activeCredential();
    findUnique.mockResolvedValue(record);

    await expect(
      service.token({
        client_id: 'solis_client_valid',
        client_secret: clientSecret,
        grant_type: 'client_credentials',
        scope: 'stations:read',
      }),
    ).resolves.toEqual({
      access_token: 'signed-m2m-token',
      expires_in: 300,
      scope: 'stations:read',
      token_type: 'Bearer',
    });
    expect(signAsync).toHaveBeenCalledWith(
      {
        credentialId: 'credential-1',
        principalType: 'SERVICE_ACCOUNT',
        scopes: ['stations:read'],
        sub: 'account-1',
        tenantId: 'tenant-1',
      },
      expect.objectContaining({ expiresIn: 300 }),
    );
  });

  it.each([
    ['wrong secret', (record: Record<string, unknown>) => record, 'wrong-secret'],
    ['revoked credential', (record: Record<string, unknown>) => ({ ...record, revokedAt: new Date(), status: 'REVOKED' }), null],
    ['expired credential', (record: Record<string, unknown>) => ({ ...record, expiresAt: new Date(0) }), null],
    ['disabled account', (record: Record<string, unknown>) => ({ ...record, serviceAccount: { ...(record.serviceAccount as object), status: 'DISABLED' } }), null],
  ])('denies %s with the same external error', async (_case, mutate, overrideSecret) => {
    const { clientSecret, record } = await activeCredential();
    findUnique.mockResolvedValue(mutate(record));

    await expect(
      service.token({
        client_id: 'solis_client_unknown_to_caller',
        client_secret: overrideSecret ?? clientSecret,
        grant_type: 'client_credentials',
      }),
    ).rejects.toThrow(new UnauthorizedException('Credenciais de cliente inválidas.'));
    expect(signAsync).not.toHaveBeenCalled();
  });

  it('denies any requested scope not assigned to the account', async () => {
    const { clientSecret, record } = await activeCredential();
    findUnique.mockResolvedValue(record);
    await expect(
      service.token({
        client_id: 'solis_client_valid',
        client_secret: clientSecret,
        grant_type: 'client_credentials',
        scope: 'sessions:read',
      }),
    ).rejects.toThrow(UnauthorizedException);
  });

  it('generates distinguishable high-entropy values and stores only an Argon2id derivative', async () => {
    const first = service.generateCredential();
    const second = service.generateCredential();
    expect(first.clientId).toMatch(/^solis_client_[A-Za-z0-9_-]{32,}$/);
    expect(first.clientSecret).toMatch(/^solis_secret_[A-Za-z0-9_-]{64,}$/);
    expect(second).not.toEqual(first);
    const hash = await service.hashSecret(first.clientSecret);
    expect(hash).toMatch(/^\$argon2id\$/);
    expect(hash).not.toContain(first.clientSecret);
  });
});
