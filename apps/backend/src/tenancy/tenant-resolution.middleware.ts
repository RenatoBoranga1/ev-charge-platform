import { Injectable, type NestMiddleware } from '@nestjs/common';
import type { NextFunction, Response } from 'express';

import type { TenantAwareRequest } from './tenant-context';
import { TenantResolverService } from './tenant-resolver.service';

@Injectable()
export class TenantResolutionMiddleware implements NestMiddleware {
  constructor(private readonly resolver: TenantResolverService) {}

  async use(
    request: TenantAwareRequest,
    _response: Response,
    next: NextFunction,
  ): Promise<void> {
    request.tenantContext =
      (await this.resolver.resolveHostname(request.hostname)) ?? undefined;
    next();
  }
}
