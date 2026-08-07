import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';

import { IdempotencyService } from '../common/idempotency.service';
import { environment } from '../config/environment';
import { AuthController } from './auth.controller';
import { JwtAuthGuard } from './jwt-auth.guard';
import { AuthService } from './auth.service';

@Module({
  imports: [
    JwtModule.register({
      secret: environment.jwtAccessSecret,
    }),
  ],
  controllers: [AuthController],
  providers: [
    AuthService,
    IdempotencyService,
    JwtAuthGuard,
  ],
  exports: [AuthService, JwtAuthGuard, JwtModule],
})
export class AuthModule {}
