import { Injectable } from '@nestjs/common';
import {
  ChargingSessionStatus,
  OperatorMembershipStatus,
  OutboxStatus,
  PaymentWebhookProcessingStatus,
  RetentionRunStatus,
} from '@solis/database';

import { SafeLogger } from '../common/safe-logger';
import { environment } from '../config/environment';
import { PrismaService } from '../database/prisma.service';
import {
  type DistributedLockLease,
  DistributedLockService,
} from '../distributed/distributed-lock.service';
import { applicationMetrics } from '../observability/metrics/prometheus-metrics.service';

export const retentionCategories = [
  'refresh_tokens',
  'ocpp_messages',
  'meter_values',
  'outbox_published',
  'outbox_dlq',
  'webhook_events',
  'expired_invitations',
  'audit_logs',
] as const;

export type RetentionCategory = (typeof retentionCategories)[number];

export interface RetentionRunResult {
  deleted: Record<RetentionCategory, number>;
  dryRun: boolean;
  locked: boolean;
  matched: Record<RetentionCategory, number>;
  runId?: string;
}

interface RetentionRunOptions {
  dryRun?: boolean;
  now?: Date;
}

interface CategoryOperation {
  category: RetentionCategory;
  count(): Promise<number>;
  cutoff?: Date;
  deleteBatch(): Promise<number>;
  enabled: boolean;
}

const terminalChargingStatuses = [
  ChargingSessionStatus.COMPLETED,
  ChargingSessionStatus.FAILED,
  ChargingSessionStatus.CANCELLED,
];

function emptyCounts(): Record<RetentionCategory, number> {
  return Object.fromEntries(retentionCategories.map((category) => [category, 0])) as Record<
    RetentionCategory,
    number
  >;
}

function cutoff(now: Date, days: number): Date {
  return new Date(now.getTime() - days * 86_400_000);
}

@Injectable()
export class RetentionService {
  private readonly logger = new SafeLogger(RetentionService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly locks: DistributedLockService,
  ) {}

  async run(options: RetentionRunOptions = {}): Promise<RetentionRunResult> {
    const dryRun = options.dryRun ?? environment.retentionDryRun;
    const now = options.now ?? new Date();
    const startedAt = performance.now();
    let outcome = 'failed';
    try {
      const result = await this.locks.runExclusive(
        'retention:database',
        (lease) => this.runOwned(lease, dryRun, now),
        { heartbeatMs: 60_000, metricName: 'retention', ttlMs: 5 * 60_000 },
      );
      if (!result.acquired) {
        outcome = 'contended';
        return { deleted: emptyCounts(), dryRun, locked: true, matched: emptyCounts() };
      }
      outcome = 'completed';
      return result.value;
    } finally {
      applicationMetrics.increment('retention_runs_total', {
        mode: dryRun ? 'dry_run' : 'delete',
        result: outcome,
      });
      applicationMetrics.observe(
        'retention_duration_seconds',
        (performance.now() - startedAt) / 1_000,
        { result: outcome },
      );
    }
  }

  private async runOwned(
    lease: DistributedLockLease,
    dryRun: boolean,
    now: Date,
  ): Promise<RetentionRunResult> {
    const operations = this.operations(now);
    const cutoffs = Object.fromEntries(
      operations.map((operation) => [operation.category, operation.cutoff?.toISOString() ?? null]),
    );
    const matched = emptyCounts();
    const deleted = emptyCounts();
    const run = await this.prisma.retentionRun.create({
      data: {
        cutoffs,
        deleted,
        dryRun,
        fencingToken: BigInt(lease.fencingToken),
        instanceId: environment.instanceId,
        matched,
        status: RetentionRunStatus.RUNNING,
      },
      select: { id: true },
    });

    try {
      for (const operation of operations) {
        if (!operation.enabled) continue;
        await lease.assertOwned();
        matched[operation.category] = await operation.count();
        applicationMetrics.increment(
          'retention_records_matched_total',
          { category: operation.category, mode: dryRun ? 'dry_run' : 'delete' },
          matched[operation.category],
        );
        if (!dryRun) {
          deleted[operation.category] = await this.deleteInBatches(operation, lease);
          applicationMetrics.increment(
            'retention_records_deleted_total',
            { category: operation.category },
            deleted[operation.category],
          );
        }
      }
      await lease.assertOwned();
      await this.prisma.retentionRun.update({
        data: {
          completedAt: new Date(),
          deleted,
          matched,
          status: RetentionRunStatus.COMPLETED,
        },
        where: { id: run.id },
      });
      this.logger.event('info', 'retention.run.completed', {
        deleted,
        dryRun,
        matched,
        runId: run.id,
      });
      return { deleted, dryRun, locked: false, matched, runId: run.id };
    } catch (error) {
      await this.prisma.retentionRun
        .update({
          data: {
            completedAt: new Date(),
            deleted,
            failureReason: error instanceof Error ? error.name.slice(0, 128) : 'UnknownError',
            matched,
            status: RetentionRunStatus.FAILED,
          },
          where: { id: run.id },
        })
        .catch(() => undefined);
      this.logger.event('error', 'retention.run.failed', {
        errorName: error instanceof Error ? error.name : 'UnknownError',
        runId: run.id,
      });
      throw error;
    }
  }

  private async deleteInBatches(
    operation: CategoryOperation,
    lease: DistributedLockLease,
  ): Promise<number> {
    let total = 0;
    for (let batch = 0; batch < environment.retentionMaxBatchesPerRun; batch += 1) {
      await lease.assertOwned();
      const deleted = await operation.deleteBatch();
      total += deleted;
      if (deleted < environment.retentionBatchSize) break;
      if (environment.retentionBatchPauseMs > 0) {
        await new Promise((resolve) => setTimeout(resolve, environment.retentionBatchPauseMs));
      }
    }
    return total;
  }

  private operations(now: Date): CategoryOperation[] {
    const refreshCutoff = cutoff(now, environment.retentionRefreshTokenDays);
    const ocppCutoff = cutoff(now, environment.retentionOcppMessageDays);
    const meterCutoff = cutoff(now, environment.retentionMeterValueDays);
    const outboxCutoff = cutoff(now, environment.retentionOutboxPublishedDays);
    const dlqCutoff = cutoff(now, Math.max(1, environment.retentionDlqDays));
    const webhookCutoff = cutoff(now, environment.retentionWebhookDays);
    const invitationCutoff = cutoff(now, environment.retentionInvitationDays);
    const auditCutoff = cutoff(now, Math.max(1, environment.retentionAuditLogDays));
    const take = environment.retentionBatchSize;

    return [
      {
        category: 'refresh_tokens',
        cutoff: refreshCutoff,
        enabled: true,
        count: () => this.prisma.refreshToken.count({ where: this.refreshTokenWhere(refreshCutoff) }),
        deleteBatch: async () => {
          const rows = await this.prisma.refreshToken.findMany({
            orderBy: { id: 'asc' },
            select: { id: true },
            take,
            where: this.refreshTokenWhere(refreshCutoff),
          });
          return rows.length === 0
            ? 0
            : (await this.prisma.refreshToken.deleteMany({ where: { id: { in: rows.map(({ id }) => id) } } })).count;
        },
      },
      {
        category: 'ocpp_messages',
        cutoff: ocppCutoff,
        enabled: true,
        count: () => this.prisma.ocppMessage.count({ where: { createdAt: { lt: ocppCutoff } } }),
        deleteBatch: async () => {
          const rows = await this.prisma.ocppMessage.findMany({
            orderBy: { id: 'asc' },
            select: { id: true },
            take,
            where: { createdAt: { lt: ocppCutoff } },
          });
          return rows.length === 0
            ? 0
            : (await this.prisma.ocppMessage.deleteMany({ where: { id: { in: rows.map(({ id }) => id) } } })).count;
        },
      },
      {
        category: 'meter_values',
        cutoff: meterCutoff,
        enabled: true,
        count: () => this.prisma.meterValue.count({ where: this.meterValueWhere(meterCutoff) }),
        deleteBatch: async () => {
          const rows = await this.prisma.meterValue.findMany({
            orderBy: { id: 'asc' },
            select: { id: true },
            take,
            where: this.meterValueWhere(meterCutoff),
          });
          return rows.length === 0
            ? 0
            : (await this.prisma.meterValue.deleteMany({ where: { id: { in: rows.map(({ id }) => id) } } })).count;
        },
      },
      {
        category: 'outbox_published',
        cutoff: outboxCutoff,
        enabled: true,
        count: () => this.prisma.outboxEvent.count({ where: this.publishedOutboxWhere(outboxCutoff) }),
        deleteBatch: async () => {
          const rows = await this.prisma.outboxEvent.findMany({
            orderBy: { id: 'asc' },
            select: { id: true },
            take,
            where: this.publishedOutboxWhere(outboxCutoff),
          });
          return rows.length === 0
            ? 0
            : (await this.prisma.outboxEvent.deleteMany({ where: { id: { in: rows.map(({ id }) => id) } } })).count;
        },
      },
      {
        category: 'outbox_dlq',
        cutoff: environment.retentionDlqDays > 0 ? dlqCutoff : undefined,
        enabled: environment.retentionDlqDays > 0,
        count: () => this.prisma.outboxEvent.count({ where: this.discardedDlqWhere(dlqCutoff) }),
        deleteBatch: async () => {
          const rows = await this.prisma.outboxEvent.findMany({
            orderBy: { id: 'asc' },
            select: { id: true },
            take,
            where: this.discardedDlqWhere(dlqCutoff),
          });
          return rows.length === 0
            ? 0
            : (await this.prisma.outboxEvent.deleteMany({ where: { id: { in: rows.map(({ id }) => id) } } })).count;
        },
      },
      {
        category: 'webhook_events',
        cutoff: webhookCutoff,
        enabled: true,
        count: () => this.prisma.paymentWebhookEvent.count({ where: this.webhookWhere(webhookCutoff) }),
        deleteBatch: async () => {
          const rows = await this.prisma.paymentWebhookEvent.findMany({
            orderBy: { id: 'asc' },
            select: { id: true },
            take,
            where: this.webhookWhere(webhookCutoff),
          });
          return rows.length === 0
            ? 0
            : (await this.prisma.paymentWebhookEvent.deleteMany({ where: { id: { in: rows.map(({ id }) => id) } } })).count;
        },
      },
      {
        category: 'expired_invitations',
        cutoff: invitationCutoff,
        enabled: true,
        count: () => this.prisma.operatorMembership.count({ where: this.invitationWhere(invitationCutoff) }),
        deleteBatch: async () => {
          const rows = await this.prisma.operatorMembership.findMany({
            orderBy: { id: 'asc' },
            select: { id: true },
            take,
            where: this.invitationWhere(invitationCutoff),
          });
          return rows.length === 0
            ? 0
            : (await this.prisma.operatorMembership.deleteMany({ where: { id: { in: rows.map(({ id }) => id) } } })).count;
        },
      },
      {
        category: 'audit_logs',
        cutoff: environment.retentionAuditLogDays > 0 ? auditCutoff : undefined,
        enabled: environment.retentionAuditLogDays > 0,
        count: () => this.prisma.auditLog.count({ where: { createdAt: { lt: auditCutoff } } }),
        deleteBatch: async () => {
          const rows = await this.prisma.auditLog.findMany({
            orderBy: { id: 'asc' },
            select: { id: true },
            take,
            where: { createdAt: { lt: auditCutoff } },
          });
          return rows.length === 0
            ? 0
            : (await this.prisma.auditLog.deleteMany({ where: { id: { in: rows.map(({ id }) => id) } } })).count;
        },
      },
    ];
  }

  private refreshTokenWhere(cutoffDate: Date) {
    return { OR: [{ expiresAt: { lt: cutoffDate } }, { revokedAt: { lt: cutoffDate } }] };
  }

  private meterValueWhere(cutoffDate: Date) {
    return {
      chargingSession: {
        completedAt: { lt: cutoffDate },
        status: { in: terminalChargingStatuses },
      },
      sampledAt: { lt: cutoffDate },
    };
  }

  private publishedOutboxWhere(cutoffDate: Date) {
    return {
      adminRequests: { none: {} },
      publishedAt: { lt: cutoffDate },
      status: OutboxStatus.PUBLISHED,
    };
  }

  private discardedDlqWhere(cutoffDate: Date) {
    return {
      adminRequests: { none: {} },
      discardedAt: { lt: cutoffDate },
      status: OutboxStatus.DEAD_LETTER,
    };
  }

  private webhookWhere(cutoffDate: Date) {
    return {
      processedAt: { lt: cutoffDate },
      processingStatus: {
        in: [
          PaymentWebhookProcessingStatus.PROCESSED,
          PaymentWebhookProcessingStatus.DUPLICATE,
        ],
      },
    };
  }

  private invitationWhere(cutoffDate: Date) {
    return {
      acceptedAt: null,
      invitationExpiresAt: { lt: cutoffDate },
      status: OperatorMembershipStatus.INVITED,
      userId: null,
    };
  }
}
