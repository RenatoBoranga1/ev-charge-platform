import { Injectable } from '@nestjs/common';
import { OutboxStatus, ReportExportJobStatus } from '@solis/database';

import { environment } from '../config/environment';
import { PrismaService } from '../database/prisma.service';
import { InstanceRegistry } from '../distributed/instance-registry.service';
import { RuntimeStateService } from '../runtime/runtime-state.service';

@Injectable()
export class AdminRuntimeOperationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly instances: InstanceRegistry,
    private readonly runtime: RuntimeStateService,
  ) {}

  async overview(tenantId: string) {
    const [outboxPending, outboxDlq, reportQueued, reportFailed] = await Promise.all([
      this.prisma.outboxEvent.count({ where: { status: OutboxStatus.PENDING, tenantId } }),
      this.prisma.outboxEvent.count({
        where: { discardedAt: null, status: OutboxStatus.DEAD_LETTER, tenantId },
      }),
      this.prisma.reportExportJob.count({
        where: { status: ReportExportJobStatus.QUEUED, tenantId },
      }),
      this.prisma.reportExportJob.count({
        where: { status: ReportExportJobStatus.FAILED, tenantId },
      }),
    ]);
    return {
      generatedAt: new Date().toISOString(),
      runtime: this.runtime.snapshot(),
      summary: { outboxDlq, outboxPending, reportFailed, reportQueued },
      version: {
        application: environment.appVersion,
        buildCommit: environment.buildCommit,
        buildTime: environment.buildTime,
      },
    };
  }

  async listInstances() {
    const [backend, worker] = await Promise.all([
      this.instances.list('solis-backend'),
      this.instances.list('solis-outbox-worker'),
    ]);
    return {
      data: [...backend, ...worker].map((instance) => ({
        draining: instance.draining,
        instanceId: instance.instanceId,
        lastHeartbeatAt: instance.lastHeartbeatAt,
        service: instance.service,
        startedAt: instance.startedAt,
        status: instance.status,
        version: instance.version,
      })),
      generatedAt: new Date().toISOString(),
    };
  }

  async listWorkers(tenantId: string) {
    const [instances, processingReports, pendingEvents] = await Promise.all([
      this.instances.list('solis-outbox-worker'),
      this.prisma.reportExportJob.count({
        where: { status: ReportExportJobStatus.PROCESSING, tenantId },
      }),
      this.prisma.outboxEvent.count({ where: { status: OutboxStatus.PENDING, tenantId } }),
    ]);
    return {
      data: instances,
      queues: { outboxPending: pendingEvents, reportProcessing: processingReports },
    };
  }

  backupStatus() {
    return {
      available: environment.backupEnabled,
      data: [],
      message: environment.backupEnabled
        ? 'Metadados de backup devem ser publicados pelo pipeline externo autorizado.'
        : 'Backups nao estao habilitados neste ambiente.',
    };
  }

  restoreTestStatus() {
    return {
      available: false,
      data: [],
      message:
        'Resultados de restore permanecem no pipeline isolado; nenhum artefato local foi exposto.',
    };
  }
}
