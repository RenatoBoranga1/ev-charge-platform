import { Injectable, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';

import { environment } from '../../config/environment';
import { RuntimeStateService } from '../../runtime/runtime-state.service';
import { PaymentReconciliationService } from './payment-reconciliation.service';

@Injectable()
export class PaymentReconciliationJob implements OnModuleInit, OnModuleDestroy {
  private timer?: NodeJS.Timeout;
  private running?: Promise<void>;

  constructor(
    private readonly reconciliation: PaymentReconciliationService,
    private readonly runtime: RuntimeStateService,
  ) {}

  onModuleInit(): void {
    if (!environment.schedulerEnabled || !environment.paymentReconciliationEnabled) {
      return;
    }
    this.runtime.setComponentReady('scheduler', true);
    this.timer = setInterval(
      () => void this.runOnce(),
      environment.paymentReconciliationIntervalMs,
    );
    this.timer.unref();
  }

  async onModuleDestroy(): Promise<void> {
    if (this.timer) clearInterval(this.timer);
    this.runtime.setComponentReady('scheduler', false);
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

    const operation = this.reconciliation.run().then(() => undefined);
    this.running = operation;
    try {
      await operation;
    } finally {
      release();
      if (this.running === operation) this.running = undefined;
    }
  }
}
