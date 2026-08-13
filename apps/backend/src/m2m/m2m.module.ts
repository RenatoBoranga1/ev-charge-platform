import { Module } from '@nestjs/common';

import { AuthModule } from '../auth/auth.module';
import { M2MApiController } from './m2m-api.controller';
import { M2MAuthController } from './m2m-auth.controller';
import { M2MAuthService } from './m2m-auth.service';
import { M2MScopeGuard } from './m2m-scope.guard';

@Module({
  controllers: [M2MAuthController, M2MApiController],
  exports: [M2MAuthService, M2MScopeGuard],
  imports: [AuthModule],
  providers: [M2MAuthService, M2MScopeGuard],
})
export class M2MModule {}
