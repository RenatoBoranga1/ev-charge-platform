import { Injectable, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';

import { SafeLogger } from '../../common/safe-logger';
import {
  shutdownTracing,
  tracingInitializationError,
} from './instrumentation';

@Injectable()
export class TracingLifecycleService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new SafeLogger(TracingLifecycleService.name);

  onModuleInit(): void {
    const errorName = tracingInitializationError();
    if (errorName) {
      this.logger.event('warn', 'tracing.initialization.failed', { errorName });
    }
  }

  async onModuleDestroy(): Promise<void> {
    await shutdownTracing();
  }
}