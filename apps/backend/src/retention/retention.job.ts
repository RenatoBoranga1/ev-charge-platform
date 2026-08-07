import { Injectable, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';

import { environment } from '../config/environment';
import { RuntimeStateService } from '../runtime/runtime-state.service';
import { RetentionService } from './retention.service';

@Injectable()
export class RetentionJob implements OnModuleInit, OnModuleDestroy {
  private timer?: NodeJS.Timeout;
  private running?: Promise<void>;

  constructor(
    private readonly retention: RetentionService,
    private readonly runtime: RuntimeStateService,
  ) {}

  onModuleInit(): void {
    if (!environment.schedulerEnabled || !environment.retentionEnabled) return;
    this.runtime.setComponentReady('retention', true);
    this.timer = setInterval(() => void this.runOnce(), environment.retentionIntervalMs);
    this.timer.unref();
  }

  async onModuleDestroy(): Promise<void> {
    if (this.timer) clearInterval(this.timer);
    this.runtime.setComponentReady('retention', false);
    await this.running?.catch(() => undefined);
  }

  async runOnce(): Promise<void> {
    if (this.running) return;
    let release: () => void;
    try {
      release = this.runtime.beginOperation();
    } catch {
      return;
    }
    const operation = this.retention.run().then(() => undefined);
    this.running = operation;
    try {
      await operation;
    } finally {
      release();
      if (this.running === operation) this.running = undefined;
    }
  }
}
