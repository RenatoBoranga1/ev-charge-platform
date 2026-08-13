import { Body, Controller, Post } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { M2MTokenResponse } from '@solis/admin-contracts';

import { Public } from '../auth/public.decorator';
import { M2MTokenDto } from './dto/m2m.dto';
import { M2MAuthService } from './m2m-auth.service';

@ApiTags('m2m-auth')
@Controller('v1/m2m')
export class M2MAuthController {
  constructor(private readonly auth: M2MAuthService) {}

  @Public()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('token')
  token(@Body() input: M2MTokenDto): Promise<M2MTokenResponse> {
    return this.auth.token(input);
  }
}
