import {
  Body,
  Controller,
  Headers,
  Post,
  Req,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';

import { IdempotencyService } from '../common/idempotency.service';
import { AuthService, type AuthSession, type AuthTokens } from './auth.service';
import { LoginDto } from './dto/login.dto';
import { RefreshDto } from './dto/refresh.dto';
import { RegisterDto } from './dto/register.dto';
import { Public } from './public.decorator';
import {
  requireTenantContext,
  type TenantAwareRequest,
} from '../tenancy/tenant-context';

@ApiTags('auth')
@Controller('v1/auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly idempotency: IdempotencyService,
  ) {}

  @Public()
  @Post('register')
  register(
    @Body() input: RegisterDto,
    @Req() request: TenantAwareRequest,
    @Headers('idempotency-key') idempotencyKey?: string,
  ): Promise<AuthSession> {
    const tenant = requireTenantContext(request);
    return this.idempotency.execute(
      `tenant:${tenant.tenantId}:auth:register:${input.email.trim().toLowerCase()}`,
      idempotencyKey,
      () => this.auth.register(input, tenant),
    );
  }

  @Public()
  @Post('login')
  login(
    @Body() input: LoginDto,
    @Req() request: TenantAwareRequest,
  ): Promise<AuthSession> {
    return this.auth.login(input, requireTenantContext(request));
  }

  @Public()
  @Post('refresh')
  refresh(
    @Body() input: RefreshDto,
    @Req() request: TenantAwareRequest,
  ): Promise<AuthTokens> {
    return this.auth.refresh(input.refreshToken, requireTenantContext(request));
  }
}
