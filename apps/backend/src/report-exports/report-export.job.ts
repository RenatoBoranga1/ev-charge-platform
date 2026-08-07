import { Injectable, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';

import { environment } from '../config/environment';
import { RuntimeStateService } from '../runtime/runtime-state.service';
import { ReportExportService } from './report-export.service';

@Injectable()
export class ReportExportJob implements OnModuleInit, OnModuleDestroy {
  private timer?: NodeJS.Timeout;
  private running?: Promise<void>;

  constructor(
    private readonly reports: ReportExportService,
    private readonly runtime: RuntimeStateService,
  ) {}

  onModuleInit(): void {
    if (!environment.schedulerEnabled || !environment.reportExportEnabled) return;
    this.runtime.setComponentReady('report-export', true);
    this.timer = setInterval(() => void this.runOnce(), environment.reportExportIntervalMs);
    this.timer.unref();
    void this.runOnce();
  }

  async onModuleDestroy(): Promise<void> {
    if (this.timer) clearInterval(this.timer);
    this.runtime.setComponentReady('report-export', false);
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
    const operation = this.reports.processNext().then(() => undefined);
    this.running = operation;
    try {
      await operation;
    } finally {
      release();
      if (this.running === operation) this.running = undefined;
    }
  }
}
