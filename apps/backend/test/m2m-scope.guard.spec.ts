import {
  type ExecutionContext,
  ForbiddenException,
  UnauthorizedException,
} from '@nestjs/common';
import type { Reflector } from '@nestjs/core';
import type { JwtService } from '@nestjs/jwt';
import { M2MScope as DatabaseM2MScope } from '@solis/database';

import { M2MScopeGuard } from '../src/m2m/m2m-scope.guard';

function requestContext(authorization = 'Bearer token') {
  const request = {
    header: jest.fn((name: string) =>
      name === 'authorization' ? authorization : undefined,
    ),
    tenantContext: undefined as unknown,
  };
  return {
    context: {
      getClass: jest.fn(),
      getHandler: jest.fn(),
      switchToHttp: () => ({ getRequest: () => request }),
    } as unknown as ExecutionContext,
    request,
  };
}

describe('M2MScopeGuard', () => {
  const getAllAndOverride = jest.fn();
  const verifyAsync = jest.fn();
  const findFirst = jest.fn();
  const guard = new M2MScopeGuard(
    { getAllAndOverride } as unknown as Reflector,
    { verifyAsync } as unknown as JwtService,
    { serviceAccountCredential: { findFirst } } as never,
  );
  const principal = {
    credentialId: 'credential-1',
    principalType: 'SERVICE_ACCOUNT',
    scopes: ['stations:read'],
    sub: 'account-1',
    tenantId: 'tenant-a',
  };
  const active = {
    expiresAt: null,
    revokedAt: null,
    serviceAccount: {
      scopes: [DatabaseM2MScope.STATIONS_READ],
      status: 'ACTIVE',
      tenant: { deletedAt: null, slug: 'tenant-a', status: 'ACTIVE' },
      tenantId: 'tenant-a',
    },
  };

  beforeEach(() => {
    getAllAndOverride.mockReset().mockReturnValue(['stations:read']);
    verifyAsync.mockReset().mockResolvedValue(principal);
    findFirst.mockReset().mockResolvedValue(active);
  });

  it('derives a strict TenantContext from the live credential graph', async () => {
    const { context, request } = requestContext();
    await expect(guard.canActivate(context)).resolves.toBe(true);
    expect(request).toMatchObject({
      m2m: principal,
      tenantContext: {
        binding: 'STRICT',
        slug: 'tenant-a',
        source: 'JWT',
        tenantId: 'tenant-a',
      },
    });
  });

  it('rejects a token when its scope is absent', async () => {
    getAllAndOverride.mockReturnValue(['reports:read']);
    await expect(guard.canActivate(requestContext().context)).rejects.toThrow(
      ForbiddenException,
    );
  });

  it('rejects a token whose scope was removed after issuance', async () => {
    findFirst.mockResolvedValue({
      ...active,
      serviceAccount: { ...active.serviceAccount, scopes: [] },
    });
    await expect(guard.canActivate(requestContext().context)).rejects.toThrow(
      UnauthorizedException,
    );
  });

  it('rejects a revoked credential even when the JWT is still valid', async () => {
    findFirst.mockResolvedValue(null);
    await expect(guard.canActivate(requestContext().context)).rejects.toThrow(
      UnauthorizedException,
    );
  });

  it('rejects a human token and a strict hostname from another tenant', async () => {
    verifyAsync.mockResolvedValue({
      email: 'driver@solis.test',
      principalType: 'USER',
      role: 'DRIVER',
      sub: 'user',
      tenantId: 'tenant-a',
    });
    await expect(guard.canActivate(requestContext().context)).rejects.toThrow(
      UnauthorizedException,
    );

    verifyAsync.mockResolvedValue(principal);
    const { context, request } = requestContext();
    request.tenantContext = {
      binding: 'STRICT',
      slug: 'tenant-b',
      source: 'CUSTOM_DOMAIN',
      tenantId: 'tenant-b',
    };
    await expect(guard.canActivate(context)).rejects.toThrow(UnauthorizedException);
    expect(findFirst).not.toHaveBeenCalled();
  });
});
