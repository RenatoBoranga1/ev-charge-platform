import { MiddlewareConsumer, Module, type NestModule } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';

import { AuthModule } from './auth/auth.module';
import { JwtAuthGuard } from './auth/jwt-auth.guard';
import { AdminModule } from './admin/admin.module';
import { ChargingHistoryModule } from './charging-history/charging-history.module';
import { ChargingModule } from './charging/charging.module';
import { CorrelationIdMiddleware } from './common/correlation-id.middleware';
import { RequestLoggingMiddleware } from './common/request-logging.middleware';
import { environment } from './config/environment';
import { ConnectorsModule } from './connectors/connectors.module';
import { DashboardModule } from './dashboard/dashboard.module';
import { DatabaseModule } from './database/database.module';
import { DistributedModule } from './distributed/distributed.module';
import { DistributedRateLimiterService } from './distributed/distributed-rate-limiter.service';
import { HealthModule } from './health/health.module';
import { MetricsModule } from './observability/metrics/metrics.module';
import { M2MModule } from './m2m/m2m.module';
import { NotificationsModule } from './notifications/notifications.module';
import { TracingModule } from './observability/tracing/tracing.module';
import { OutboxModule } from './outbox/outbox.module';
import { PaymentsModule } from './payments/payments.module';
import { PublicApiModule } from './public-api/public-api.module';
import { RedisModule } from './redis/redis.module';
import { ReportExportModule } from './report-exports/report-export.module';
import { RetentionModule } from './retention/retention.module';
import { RuntimeModule } from './runtime/runtime.module';
import { RuntimeRequestMiddleware } from './runtime/runtime-request.middleware';
import {
  distributedRateLimitTracker,
  httpRateLimitFor,
  RedisThrottlerStorage,
} from './security/distributed-throttler';
import { ReservationsModule } from './reservations/reservations.module';
import { StationsModule } from './stations/stations.module';
import { SupportModule } from './support/support.module';
import { SmartFeaturesModule } from './smart-features/smart-features.module';
import { TenancyModule } from './tenancy/tenancy.module';
import { TenantResolutionMiddleware } from './tenancy/tenant-resolution.middleware';
import { UsersModule } from './users/users.module';
import { VehiclesModule } from './vehicles/vehicles.module';
import { WebhooksModule } from './webhooks/webhooks.module';

@Module({
  imports: [
    ThrottlerModule.forRootAsync({
      imports: [DistributedModule],
      inject: [DistributedRateLimiterService],
      useFactory: (rateLimiter: DistributedRateLimiterService) => ({
        getTracker: distributedRateLimitTracker,
        skipIf: () => !environment.rateLimitEnabled,
        storage: new RedisThrottlerStorage(rateLimiter),
        throttlers: [{ limit: httpRateLimitFor, ttl: 60_000 }],
      }),
    }),
    DatabaseModule,
    TenancyModule,
    MetricsModule,
    TracingModule,
    RuntimeModule,
    RedisModule,
    DistributedModule,
    RetentionModule,
    ReportExportModule,
    DashboardModule,
    M2MModule,
    AdminModule,
    NotificationsModule,
    OutboxModule,
    AuthModule,
    UsersModule,
    VehiclesModule,
    StationsModule,
    ConnectorsModule,
    ReservationsModule,
    ChargingHistoryModule,
    ChargingModule,
    PaymentsModule,
    PublicApiModule,
    WebhooksModule,
    SupportModule,
    SmartFeaturesModule,
    HealthModule,
  ],
  providers: [
    { provide: APP_GUARD, useExisting: JwtAuthGuard },
    { provide: APP_GUARD, useClass: ThrottlerGuard },
  ],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    consumer
      .apply(
        CorrelationIdMiddleware,
        TenantResolutionMiddleware,
        RequestLoggingMiddleware,
        RuntimeRequestMiddleware,
      )
      .forRoutes('*');
  }
}
