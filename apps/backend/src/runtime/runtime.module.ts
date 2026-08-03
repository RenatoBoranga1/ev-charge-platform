import { Global, Module } from '@nestjs/common';

import { RuntimeRequestMiddleware } from './runtime-request.middleware';
import { RuntimeStateService } from './runtime-state.service';

@Global()
@Module({
  exports: [RuntimeRequestMiddleware, RuntimeStateService],
  providers: [RuntimeRequestMiddleware, RuntimeStateService],
})
export class RuntimeModule {}
