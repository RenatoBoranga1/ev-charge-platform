import { type ExecutionContext, UnauthorizedException } from '@nestjs/common';
import type { JwtService } from '@nestjs/jwt';
import type { Reflector } from '@nestjs/core';

import { JwtAuthGuard } from '../src/auth/jwt-auth.guard';
import { environment } from '../src/config/environment';

function createContext(authorization?: string): {
  context: ExecutionContext;
  request: { header: jest.Mock; tenantContext?: unknown; user?: unknown };
} {
  const request = {
    header: jest.fn().mockReturnValue(authorization),
  };
  const context = {
    getClass: jest.fn(),
    getHandler: jest.fn(),
    switchToHttp: () => ({ getRequest: () => request }),
  } as unknown as ExecutionContext;
  return { context, request };
}

describe('JwtAuthGuard', () => {
  const verifyAsync = jest.fn();
  const getAllAndOverride = jest.fn();
  const findFirst = jest.fn<Promise<{ id: string } | null>, [unknown]>();
  const guard = new JwtAuthGuard(
    { verifyAsync } as unknown as JwtService,
    { getAllAndOverride } as unknown as Reflector,
    { user: { findFirst } } as never,
  );

  beforeEach(() => {
    verifyAsync.mockReset();
    getAllAndOverride.mockReset();
    findFirst.mockReset();
    findFirst.mockResolvedValue({ id: 'user' });
  });

  it('allows routes explicitly marked public', async () => {
    getAllAndOverride.mockReturnValue(true);
    await expect(guard.canActivate(createContext().context)).resolves.toBe(true);
  });

  it('rejects missing bearer tokens', async () => {
    getAllAndOverride.mockReturnValue(false);
    await expect(guard.canActivate(createContext().context)).rejects.toThrow(UnauthorizedException);
  });

  it('attaches valid JWT claims to the request', async () => {
    getAllAndOverride.mockReturnValue(false);
    const claims = { email: 'user@solis.test', role: 'DRIVER', sub: 'user', tenantId: 'tenant' };
    verifyAsync.mockResolvedValue(claims);
    const { context, request } = createContext('Bearer token');
    await expect(guard.canActivate(context)).resolves.toBe(true);
    expect(request.user).toEqual(claims);
  });

  it('rejects a valid token from another strict hostname tenant', async () => {
    getAllAndOverride.mockReturnValue(false);
    verifyAsync.mockResolvedValue({ email: 'user@solis.test', role: 'DRIVER', sub: 'user', tenantId: 'tenant-b' });
    const { context, request } = createContext('Bearer token');
    request.tenantContext = {
      binding: 'STRICT',
      slug: 'tenant-a',
      source: 'CUSTOM_DOMAIN',
      tenantId: 'tenant-a',
    };
    await expect(guard.canActivate(context)).rejects.toThrow(UnauthorizedException);
    expect(findFirst).not.toHaveBeenCalled();
  });

  it('accepts a JWT signed by an unexpired previous key', async () => {
    getAllAndOverride.mockReturnValue(false);
    const originalPrevious = environment.jwtAccessSecrets.previous;
    environment.jwtAccessSecrets.previous = {
      expiresAt: new Date('2099-01-01T00:00:00.000Z'),
      keyId: 'jwt-previous',
      value: 'previous-jwt-secret',
    };
    const claims = { email: 'user@solis.test', role: 'DRIVER', sub: 'user', tenantId: 'tenant' };
    verifyAsync.mockRejectedValueOnce(new Error('wrong current key')).mockResolvedValueOnce(claims);

    try {
      await expect(guard.canActivate(createContext('Bearer previous-token').context)).resolves.toBe(
        true,
      );
      expect(verifyAsync).toHaveBeenNthCalledWith(2, 'previous-token', {
        algorithms: ['HS256'],
        secret: 'previous-jwt-secret',
      });
    } finally {
      environment.jwtAccessSecrets.previous = originalPrevious;
    }
  });

  it('rejects tokens that fail verification', async () => {
    getAllAndOverride.mockReturnValue(false);
    verifyAsync.mockRejectedValue(new Error('invalid'));
    await expect(guard.canActivate(createContext('Bearer invalid').context)).rejects.toThrow(
      UnauthorizedException,
    );
  });

  it('rejects a valid token after the user is blocked', async () => {
    getAllAndOverride.mockReturnValue(false);
    verifyAsync.mockResolvedValue({ email: 'user@solis.test', role: 'DRIVER', sub: 'user', tenantId: 'tenant' });
    findFirst.mockResolvedValue(null);

    await expect(guard.canActivate(createContext('Bearer token').context)).rejects.toThrow(
      UnauthorizedException,
    );
    expect(findFirst).toHaveBeenCalledWith({
      select: { id: true },
      where: {
        deletedAt: null,
        id: 'user',
        isBlocked: false,
        tenant: { deletedAt: null, status: 'ACTIVE' },
        tenantId: 'tenant',
      },
    });
  });

  it('rejects M2M tokens in user routes', async () => {
    getAllAndOverride.mockReturnValue(false);
    verifyAsync.mockResolvedValue({
      credentialId: 'credential',
      principalType: 'SERVICE_ACCOUNT',
      scopes: ['stations:read'],
      sub: 'service-account',
      tenantId: 'tenant',
    });

    await expect(guard.canActivate(createContext('Bearer m2m').context)).rejects.toThrow(
      UnauthorizedException,
    );
    expect(findFirst).not.toHaveBeenCalled();
  });
});
