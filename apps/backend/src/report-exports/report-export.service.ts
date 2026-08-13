import type { ReadStream } from 'node:fs';

import { ConflictException, GoneException, Injectable, NotFoundException } from '@nestjs/common';
import {
  ChargingSessionStatus,
  Prisma,
  ReportExportFormat,
  ReportExportJobStatus,
  ReportType,
} from '@solis/database';

import type { AuthUser } from '../auth/auth-user';
import { SafeLogger } from '../common/safe-logger';
import { environment } from '../config/environment';
import { PrismaService } from '../database/prisma.service';
import type { DistributedLockLease } from '../distributed/distributed-lock.service';
import { DistributedLockService } from '../distributed/distributed-lock.service';
import { applicationMetrics } from '../observability/metrics/prometheus-metrics.service';
import { AdminAuditService } from '../admin/audit/admin-audit.service';
import { TenantQuotaService } from '../tenancy/tenant-quota.service';
import type { CreateReportExportDto, ReportExportListQueryDto } from './report-export.dto';
import { ReportStorage } from './report-storage';

interface RequestContext {
  correlationId: string;
  ipAddress?: string;
  userAgent?: string;
}

const reportSelect = {
  completedAt: true,
  createdAt: true,
  errorCode: true,
  expiresAt: true,
  failedAt: true,
  fileReference: true,
  filters: true,
  format: true,
  id: true,
  progress: true,
  reportType: true,
  requestedByUserId: true,
  rowCount: true,
  startedAt: true,
  status: true,
  tenantId: true,
  version: true,
} satisfies Prisma.ReportExportJobSelect;

type ReportRecord = Prisma.ReportExportJobGetPayload<{ select: typeof reportSelect }>;

function present(job: ReportRecord) {
  return {
    ...job,
    completedAt: job.completedAt?.toISOString() ?? null,
    createdAt: job.createdAt.toISOString(),
    expiresAt: job.expiresAt.toISOString(),
    failedAt: job.failedAt?.toISOString() ?? null,
    fileReference: undefined,
    startedAt: job.startedAt?.toISOString() ?? null,
  };
}

function csvCell(value: unknown): string {
  let serialized = '';
  if (typeof value === 'string') serialized = value;
  else if (typeof value === 'number' || typeof value === 'boolean' || typeof value === 'bigint') {
    serialized = value.toString();
  } else if (value instanceof Date) serialized = value.toISOString();
  else if (Prisma.Decimal.isDecimal(value)) serialized = value.toString();
  return `"${serialized.replaceAll('"', '""')}"`;
}

function parsedDate(value: unknown): Date | undefined {
  if (typeof value !== 'string' || !value.trim()) return undefined;
  const parsed = new Date(value);
  if (Number.isNaN(parsed.valueOf())) throw new ConflictException('Filtro de data invalido.');
  return parsed;
}

@Injectable()
export class ReportExportService {
  private readonly logger = new SafeLogger(ReportExportService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly locks: DistributedLockService,
    private readonly storage: ReportStorage,
    private readonly audit: AdminAuditService,
    private readonly quota: TenantQuotaService,
  ) {}

  async create(user: AuthUser, input: CreateReportExportDto, context: RequestContext) {
    const expiresAt = new Date(Date.now() + environment.reportExportTtlHours * 3_600_000);
    const job = await this.prisma.$transaction(async (transaction) => {
      await this.quota.assertWithinTransaction(
        transaction,
        user.tenantId,
        'REPORT_EXPORTS',
        (period) => {
          const start = new Date();
          if (period === 'DAILY') start.setUTCHours(0, 0, 0, 0);
          else if (period === 'MONTHLY') {
            start.setUTCDate(1);
            start.setUTCHours(0, 0, 0, 0);
          }
          return transaction.reportExportJob.count({
            where: {
              ...(period === 'STATIC' ? {} : { createdAt: { gte: start } }),
              tenantId: user.tenantId,
            },
          });
        },
      );
      const created = await transaction.reportExportJob.create({
        data: {
          expiresAt,
          filters: input.filters as Prisma.InputJsonValue,
          format: ReportExportFormat.CSV,
          reportType: ReportType.CHARGING_SESSIONS,
          requestedByUserId: user.sub,
          tenantId: user.tenantId,
        },
        select: reportSelect,
      });
      await this.audit.record(
        {
          action: 'REPORT_EXPORT_QUEUED',
          after: present(created),
          correlationId: context.correlationId,
          entityId: created.id,
          entityType: 'ReportExportJob',
          ipAddress: context.ipAddress,
          tenantId: user.tenantId,
          userAgent: context.userAgent,
          userId: user.sub,
        },
        transaction,
      );
      return created;
    });
    applicationMetrics.increment('admin_report_exports_total', { result: 'queued' });
    return present(job);
  }

  async list(tenantId: string, query: ReportExportListQueryDto) {
    const rows = await this.prisma.reportExportJob.findMany({
      cursor: query.cursor ? { id: query.cursor } : undefined,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      select: reportSelect,
      skip: query.cursor ? 1 : 0,
      take: query.limit + 1,
      where: { status: query.status, tenantId },
    });
    const data = rows.slice(0, query.limit).map(present);
    return { data, nextCursor: rows.length > query.limit ? (data.at(-1)?.id ?? null) : null };
  }

  async get(tenantId: string, id: string) {
    return present(await this.required(tenantId, id));
  }

  async cancel(user: AuthUser, id: string, context: RequestContext) {
    const before = await this.required(user.tenantId, id);
    if (
      before.status !== ReportExportJobStatus.QUEUED &&
      before.status !== ReportExportJobStatus.PROCESSING
    ) {
      throw new ConflictException('Somente relatorios pendentes podem ser cancelados.');
    }
    const changed = await this.prisma.$transaction(async (transaction) => {
      const update = await transaction.reportExportJob.updateMany({
        data: { status: ReportExportJobStatus.CANCELLED, version: { increment: 1 } },
        where: { id, status: before.status, tenantId: user.tenantId, version: before.version },
      });
      if (update.count !== 1) throw new ConflictException('Relatorio alterado concorrentemente.');
      const after = await transaction.reportExportJob.findUniqueOrThrow({
        select: reportSelect,
        where: { id },
      });
      await this.audit.record(
        {
          action: 'REPORT_EXPORT_CANCELLED',
          after: present(after),
          before: present(before),
          correlationId: context.correlationId,
          entityId: id,
          entityType: 'ReportExportJob',
          ipAddress: context.ipAddress,
          tenantId: user.tenantId,
          userAgent: context.userAgent,
          userId: user.sub,
        },
        transaction,
      );
      return after;
    });
    if (changed.fileReference) await this.storage.remove(changed.fileReference);
    return present(changed);
  }

  async download(
    user: AuthUser,
    id: string,
    context: RequestContext,
  ): Promise<{ filename: string; stream: ReadStream }> {
    const job = await this.required(user.tenantId, id);
    if (job.expiresAt <= new Date()) {
      await this.expire(job);
      throw new GoneException('O arquivo do relatorio expirou.');
    }
    if (job.status !== ReportExportJobStatus.COMPLETED || !job.fileReference) {
      throw new ConflictException('O relatorio ainda nao esta disponivel.');
    }
    await this.audit.record({
      action: 'REPORT_EXPORT_DOWNLOADED',
      correlationId: context.correlationId,
      entityId: id,
      entityType: 'ReportExportJob',
      ipAddress: context.ipAddress,
      result: { format: job.format, reportType: job.reportType, rowCount: job.rowCount },
      tenantId: user.tenantId,
      userAgent: context.userAgent,
      userId: user.sub,
    });
    return {
      filename: `solis-charging-sessions-${id}.csv`,
      stream: this.storage.open(job.fileReference),
    };
  }

  async processNext(): Promise<boolean> {
    await this.recoverAndExpire();
    const result = await this.locks.runExclusive(
      'report-export:worker',
      (lease) => this.processOwned(lease),
      { heartbeatMs: 20_000, metricName: 'report-export', ttlMs: 60_000 },
    );
    return result.acquired ? result.value : false;
  }

  private async processOwned(lease: DistributedLockLease): Promise<boolean> {
    const queued = await this.prisma.reportExportJob.findFirst({
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      select: reportSelect,
      where: { status: ReportExportJobStatus.QUEUED },
    });
    if (!queued) return false;
    const claimed = await this.prisma.reportExportJob.updateMany({
      data: {
        startedAt: new Date(),
        status: ReportExportJobStatus.PROCESSING,
        version: { increment: 1 },
      },
      where: { id: queued.id, status: ReportExportJobStatus.QUEUED, version: queued.version },
    });
    if (claimed.count !== 1) return false;
    const reference = `${queued.id}.csv`;
    try {
      await this.storage.create(
        reference,
        '\uFEFF' +
          [
            'id',
            'status',
            'estacao',
            'conector',
            'motorista',
            'energia_kwh',
            'valor',
            'inicio',
            'fim',
          ]
            .map(csvCell)
            .join(',') +
          '\n',
      );
      const filters = queued.filters as Record<string, unknown>;
      const from = parsedDate(filters.from);
      const to = parsedDate(filters.to);
      const status =
        typeof filters.status === 'string' &&
        Object.values(ChargingSessionStatus).includes(filters.status as ChargingSessionStatus)
          ? (filters.status as ChargingSessionStatus)
          : undefined;
      let cursor: string | undefined;
      let rowCount = 0;
      while (rowCount < environment.reportExportMaxRows) {
        await lease.assertOwned();
        const current = await this.prisma.reportExportJob.findUnique({
          select: { status: true },
          where: { id: queued.id },
        });
        if (current?.status === ReportExportJobStatus.CANCELLED) {
          await this.storage.remove(reference);
          return true;
        }
        const take = Math.min(
          environment.reportExportBatchSize,
          environment.reportExportMaxRows - rowCount,
        );
        const rows = await this.prisma.chargingSession.findMany({
          cursor: cursor ? { id: cursor } : undefined,
          orderBy: { id: 'asc' },
          select: {
            completedAt: true,
            connector: { select: { code: true } },
            energyKwh: true,
            id: true,
            startedAt: true,
            station: { select: { name: true } },
            status: true,
            totalAmount: true,
            user: { select: { email: true } },
          },
          skip: cursor ? 1 : 0,
          take,
          where: {
            createdAt: { gte: from, lte: to },
            deletedAt: null,
            station: { tenantId: queued.tenantId },
            status,
          },
        });
        if (rows.length === 0) break;
        await this.storage.append(
          reference,
          rows
            .map((row) =>
              [
                row.id,
                row.status,
                row.station.name,
                row.connector.code,
                row.user.email,
                row.energyKwh,
                row.totalAmount,
                row.startedAt,
                row.completedAt,
              ]
                .map(csvCell)
                .join(','),
            )
            .join('\n') + '\n',
        );
        rowCount += rows.length;
        cursor = rows.at(-1)?.id;
        await this.prisma.reportExportJob.updateMany({
          data: {
            progress: Math.min(
              95,
              Math.max(1, Math.floor((rowCount / environment.reportExportMaxRows) * 95)),
            ),
            rowCount,
            version: { increment: 1 },
          },
          where: { id: queued.id, status: ReportExportJobStatus.PROCESSING },
        });
        if (rows.length < take) break;
      }
      await lease.assertOwned();
      await this.prisma.reportExportJob.updateMany({
        data: {
          completedAt: new Date(),
          fileReference: reference,
          progress: 100,
          rowCount,
          status: ReportExportJobStatus.COMPLETED,
          version: { increment: 1 },
        },
        where: { id: queued.id, status: ReportExportJobStatus.PROCESSING },
      });
      applicationMetrics.increment('admin_report_exports_total', { result: 'completed' });
      return true;
    } catch (error) {
      await this.storage.remove(reference).catch(() => undefined);
      await this.prisma.reportExportJob.updateMany({
        data: {
          errorCode: error instanceof Error ? error.name.slice(0, 128) : 'UnknownError',
          failedAt: new Date(),
          status: ReportExportJobStatus.FAILED,
          version: { increment: 1 },
        },
        where: { id: queued.id, status: ReportExportJobStatus.PROCESSING },
      });
      applicationMetrics.increment('admin_report_exports_total', { result: 'failed' });
      this.logger.event('error', 'report_export.failed', {
        errorName: error instanceof Error ? error.name : 'UnknownError',
        jobId: queued.id,
      });
      return true;
    }
  }

  private async required(tenantId: string, id: string): Promise<ReportRecord> {
    const job = await this.prisma.reportExportJob.findFirst({
      select: reportSelect,
      where: { id, tenantId },
    });
    if (!job) throw new NotFoundException('Relatorio nao encontrado.');
    return job;
  }

  private async recoverAndExpire(): Promise<void> {
    const stale = new Date(Date.now() - environment.reportExportStaleAfterMs);
    const abandoned = await this.prisma.reportExportJob.findMany({
      select: { id: true },
      take: environment.reportExportBatchSize,
      where: { startedAt: { lt: stale }, status: ReportExportJobStatus.PROCESSING },
    });
    await Promise.all(
      abandoned.map((job) => this.storage.remove(`${job.id}.csv`).catch(() => undefined)),
    );
    if (abandoned.length > 0) {
      await this.prisma.reportExportJob.updateMany({
        data: {
          errorCode: 'STALE_WORKER_RECOVERY',
          startedAt: null,
          status: ReportExportJobStatus.QUEUED,
          version: { increment: 1 },
        },
        where: {
          id: { in: abandoned.map((job) => job.id) },
          status: ReportExportJobStatus.PROCESSING,
        },
      });
    }
    const expired = await this.prisma.reportExportJob.findMany({
      select: reportSelect,
      take: environment.reportExportBatchSize,
      where: { expiresAt: { lte: new Date() }, status: ReportExportJobStatus.COMPLETED },
    });
    await Promise.all(expired.map((job) => this.expire(job)));
  }

  private async expire(job: ReportRecord): Promise<void> {
    if (job.fileReference) await this.storage.remove(job.fileReference).catch(() => undefined);
    await this.prisma.reportExportJob.updateMany({
      data: {
        fileReference: null,
        status: ReportExportJobStatus.EXPIRED,
        version: { increment: 1 },
      },
      where: { id: job.id, status: ReportExportJobStatus.COMPLETED },
    });
  }
}
