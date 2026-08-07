import { Injectable } from '@nestjs/common';
import { OutboxStatus } from '@solis/database';

import { environment } from '../config/environment';
import { PrismaService } from '../database/prisma.service';
import { InstanceRegistry } from '../distributed/instance-registry.service';
import { Ocpp16CentralSystemService } from '../ocpp/ocpp16-central-system.service';
import { RedisService } from '../redis/redis.service';
import { RuntimeStateService } from '../runtime/runtime-state.service';

export type HealthStatus = 'disabled' | 'down' | 'up';

export interface ComponentHealth {
  latencyMs?: number;
  status: HealthStatus;
}

export interface ReadinessSnapshot {
  checks: {
    database: ComponentHealth;
    jobs: ComponentHealth;
    migrations: ComponentHealth;
    ocpp: ComponentHealth & { connectedChargePoints?: number };
    outbox: ComponentHealth & { failed?: number; pending?: number };
    outboxWorker: ComponentHealth;
    redis: ComponentHealth;
  };
  service: 'solis-backend';
  status: 'ok' | 'unavailable';
}

@Injectable()
export class HealthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    private readonly runtime: RuntimeStateService,
    private readonly ocpp: Ocpp16CentralSystemService,
    private readonly instances: InstanceRegistry,
  ) {}

  live(): { service: 'solis-backend'; status: 'ok'; uptimeSeconds: number } {
    return {
      service: 'solis-backend',
      status: 'ok',
      uptimeSeconds: Math.floor(process.uptime()),
    };
  }

  async readiness(): Promise<ReadinessSnapshot> {
    const [database, redis, migrations, outbox, outboxWorker] = await Promise.all([
      this.check(() => this.prisma.$queryRaw`SELECT 1`),
      this.check(() => this.redis.ping()),
      this.check(async () => {
        const rows = await this.prisma.$queryRaw<Array<{ unresolved: number }>>`
          SELECT COUNT(*)::int AS unresolved
          FROM "_prisma_migrations"
          WHERE finished_at IS NULL AND rolled_back_at IS NULL
        `;
        if ((rows[0]?.unresolved ?? 1) !== 0) throw new Error('Unresolved migration.');
      }),
      this.outboxHealth(),
      this.outboxWorkerHealth(),
    ]);
    const ocppSnapshot = this.ocpp.operationalSnapshot();
    const ocpp: ReadinessSnapshot['checks']['ocpp'] = environment.ocppEnabled
      ? {
          connectedChargePoints: ocppSnapshot.connectedChargePoints,
          status: ocppSnapshot.listening ? 'up' : 'down',
        }
      : { status: 'disabled' };

    const jobsRequired = environment.schedulerEnabled && environment.paymentReconciliationEnabled;
    const jobs: ComponentHealth = jobsRequired
      ? { status: this.runtime.componentReady('scheduler') ? 'up' : 'down' }
      : { status: 'disabled' };
    const phaseReady = this.runtime.snapshot().phase === 'ready';
    const required = [database, redis, migrations, ocpp, outboxWorker, jobs].filter(
      (component) => component.status !== 'disabled',
    );

    return {
      checks: { database, jobs, migrations, ocpp, outbox, outboxWorker, redis },
      service: 'solis-backend',
      status:
        phaseReady && required.every((component) => component.status === 'up')
          ? 'ok'
          : 'unavailable',
    };
  }

  private async outboxWorkerHealth(): Promise<ComponentHealth> {
    if (environment.outboxWorkerEnabled) {
      return { status: this.runtime.componentReady('outbox-worker') ? 'up' : 'down' };
    }
    if (!environment.outboxWorkerRequired) return { status: 'disabled' };
    return this.check(async () => {
      const workers = await this.instances.list('solis-outbox-worker');
      if (!workers.some((worker) => this.instances.isRoutable(worker))) {
        throw new Error('No routable Outbox worker.');
      }
    });
  }
  private async outboxHealth(): Promise<ReadinessSnapshot['checks']['outbox']> {
    const startedAt = performance.now();
    try {
      const [pending, failed] = await this.withTimeout(
        Promise.all([
          this.prisma.outboxEvent.count({ where: { status: OutboxStatus.PENDING } }),
          this.prisma.outboxEvent.count({ where: { status: OutboxStatus.FAILED } }),
        ]),
      );
      return { failed, latencyMs: this.elapsed(startedAt), pending, status: 'up' };
    } catch {
      return { latencyMs: this.elapsed(startedAt), status: 'down' };
    }
  }

  private async check(work: () => Promise<unknown>): Promise<ComponentHealth> {
    const startedAt = performance.now();
    try {
      await this.withTimeout(work());
      return { latencyMs: this.elapsed(startedAt), status: 'up' };
    } catch {
      return { latencyMs: this.elapsed(startedAt), status: 'down' };
    }
  }

  private elapsed(startedAt: number): number {
    return Math.max(0, Math.round(performance.now() - startedAt));
  }

  private withTimeout<T>(operation: Promise<T>): Promise<T> {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(
        () => reject(new Error('Health check timed out.')),
        environment.healthCheckTimeoutMs,
      );
      timer.unref();
      operation.then(
        (value) => {
          clearTimeout(timer);
          resolve(value);
        },
        (error: unknown) => {
          clearTimeout(timer);
          reject(error instanceof Error ? error : new Error('Health check failed.'));
        },
      );
    });
  }
}
