import { Controller, Get } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';

import { Public } from '../auth/public.decorator';
import { environment } from '../config/environment';

@ApiTags('operations')
@Controller()
export class VersionController {
  @Public()
  @Get('version')
  version(): {
    buildCommit: string;
    buildTime: string;
    service: 'solis-backend';
    version: string;
  } {
    return {
      buildCommit: environment.buildCommit,
      buildTime: environment.buildTime,
      service: 'solis-backend',
      version: environment.appVersion,
    };
  }
}
