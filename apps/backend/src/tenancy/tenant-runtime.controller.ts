import { Controller, Get, Req } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';

import { Public } from '../auth/public.decorator';
import {
  requireTenantContext,
  type TenantAwareRequest,
} from './tenant-context';
import { TenantRuntimeService } from './tenant-runtime.service';

@ApiTags('tenant-runtime')
@Controller('v1/tenant-runtime')
export class TenantRuntimeController {
  constructor(private readonly runtime: TenantRuntimeService) {}

  @Public()
  @Get()
  configuration(@Req() request: TenantAwareRequest) {
    return this.runtime.resolve(requireTenantContext(request).tenantId);
  }
}
