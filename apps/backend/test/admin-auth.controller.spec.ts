import { UnauthorizedException } from '@nestjs/common';
import type { Request, Response } from 'express';

import { AdminAuthController } from '../src/admin/access/admin-auth.controller';
import { verifyCsrfToken } from '../src/admin/access/csrf-token';

interface CookieOptions {
  httpOnly: boolean;
  sameSite: string;
  secure: boolean;
}

type CookieCall = [name: string, value: string, options: CookieOptions];

describe('AdminAuthController secure cookies', () => {
  const tenantContext = {
    binding: 'STRICT',
    slug: 'solis',
    source: 'CUSTOM_DOMAIN',
    tenantId: 'tenant-1',
  } as const;
  const login = jest.fn();
  const refresh = jest.fn();
  const logout = jest.fn();
  const controller = new AdminAuthController({ login, logout, refresh } as never);
  const response = {
    clearCookie: jest.fn(),
    cookie: jest.fn(),
  } as unknown as Response;

  beforeEach(() => {
    jest.clearAllMocks();
    login.mockResolvedValue({
      refreshToken: 'refresh-token',
      session: { accessToken: 'access-token' },
    });
    refresh.mockResolvedValue({
      refreshToken: 'rotated-refresh-token',
      session: { accessToken: 'rotated-access-token' },
    });
  });

  it('issues a signed CSRF cookie and accepts it during refresh', async () => {
    await controller.login(
      { email: 'admin@solis.local', password: 'password' },
      { tenantContext } as never,
      response,
    );
    const cookieCalls = (response.cookie as jest.Mock).mock.calls as CookieCall[];
    const csrfCall = cookieCalls.find(([name]) => name === 'solis_admin_csrf');
    const csrfToken = csrfCall?.[1] as string;

    expect(verifyCsrfToken(csrfToken)).toBe(true);
    expect(csrfCall?.[2]).toMatchObject({
      httpOnly: false,
      sameSite: 'strict',
      secure: false,
    });

    const request = {
      header: jest.fn().mockReturnValue(
        `solis_admin_csrf=${csrfToken}; solis_admin_refresh=refresh-token`,
      ),
      tenantContext,
    } as unknown as Request;
    await expect(controller.refresh(request, csrfToken, response)).resolves.toEqual({
      accessToken: 'rotated-access-token',
    });
    expect(refresh).toHaveBeenCalledWith('refresh-token', tenantContext);
  });

  it('rejects an unsigned double-submit token', async () => {
    const request = {
      header: jest
        .fn()
        .mockReturnValue(
          'solis_admin_csrf=unsigned; solis_admin_refresh=refresh-token',
        ),
      tenantContext,
    } as unknown as Request;

    await expect(controller.refresh(request, 'unsigned', response)).rejects.toThrow(
      UnauthorizedException,
    );
    expect(refresh).not.toHaveBeenCalled();
  });
});
