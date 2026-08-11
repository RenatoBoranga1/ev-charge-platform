import {
  Body,
  Controller,
  Get,
  Headers,
  Post,
  Req,
  Res,
  UnauthorizedException,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import { LoginDto } from '../../auth/dto/login.dto';
import { Public } from '../../auth/public.decorator';
import { environment } from '../../config/environment';
import { CurrentAdmin, RequireAdminPermissions, type AdminActor } from './admin-access';
import { AdminAuthService } from './admin-auth.service';
import { createCsrfToken, verifyCsrfToken } from './csrf-token';
import {
  requireTenantContext,
  type TenantAwareRequest,
} from '../../tenancy/tenant-context';

const refreshCookie = 'solis_admin_refresh';
const csrfCookie = 'solis_admin_csrf';

function cookies(request: Request): Record<string, string> {
  return Object.fromEntries(
    (request.header('cookie') ?? '')
      .split(';')
      .map((part) => part.trim().split('=', 2))
      .filter((part): part is [string, string] => part.length === 2)
      .map(([key, value]) => [key, decodeURIComponent(value)]),
  );
}

@ApiTags('admin-auth')
@Controller('v1/admin/auth')
export class AdminAuthController {
  constructor(private readonly adminAuth: AdminAuthService) {}

  @Public()
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Post('login')
  async login(
    @Body() input: LoginDto,
    @Req() request: TenantAwareRequest,
    @Res({ passthrough: true }) response: Response,
  ) {
    const result = await this.adminAuth.login(input, requireTenantContext(request));
    this.setSessionCookies(response, result.refreshToken);
    return result.session;
  }

  @Public()
  @Post('refresh')
  async refresh(
    @Req() request: TenantAwareRequest,
    @Headers('x-csrf-token') csrfHeader: string | undefined,
    @Res({ passthrough: true }) response: Response,
  ) {
    const values = cookies(request);
    if (
      !csrfHeader ||
      !values[csrfCookie] ||
      csrfHeader !== values[csrfCookie] ||
      !verifyCsrfToken(values[csrfCookie]) ||
      !values[refreshCookie]
    ) {
      throw new UnauthorizedException('Proteção CSRF inválida.');
    }
    const result = await this.adminAuth.refresh(
      values[refreshCookie],
      requireTenantContext(request),
    );
    this.setSessionCookies(response, result.refreshToken);
    return result.session;
  }

  @RequireAdminPermissions()
  @Post('logout')
  async logout(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<{ success: true }> {
    await this.adminAuth.logout(cookies(request)[refreshCookie]);
    const domain = environment.cookieDomain ? { domain: environment.cookieDomain } : {};
    response.clearCookie(refreshCookie, { ...domain, path: '/v1/admin/auth' });
    response.clearCookie(csrfCookie, { ...domain, path: '/' });
    return { success: true };
  }

  @RequireAdminPermissions()
  @Get('me')
  me(@CurrentAdmin() actor: AdminActor): AdminActor {
    return actor;
  }

  private setSessionCookies(response: Response, token: string): void {
    const shared = {
      ...(environment.cookieDomain ? { domain: environment.cookieDomain } : {}),
      secure: environment.cookieSecure,
    };
    response.cookie(refreshCookie, token, {
      ...shared,
      httpOnly: true,
      maxAge: environment.refreshTokenTtlDays * 86_400_000,
      path: '/v1/admin/auth',
      sameSite: 'strict',
    });
    response.cookie(csrfCookie, createCsrfToken(), {
      ...shared,
      httpOnly: false,
      maxAge: environment.refreshTokenTtlDays * 86_400_000,
      path: '/',
      sameSite: 'strict',
    });
  }
}
