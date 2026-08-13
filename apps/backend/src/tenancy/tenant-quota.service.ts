import { ForbiddenException, Injectable } from '@nestjs/common';
import type {
  TenantQuotaKey,
  TenantQuotaPeriod,
} from '@solis/admin-contracts';
import { Prisma } from '@solis/database';

import { PrismaService } from '../database/prisma.service';

@Injectable()
export class TenantQuotaService {
  constructor(private readonly prisma: PrismaService) {}

  async assertAvailable(
    tenantId: string,
    key: TenantQuotaKey,
    currentUsage: number,
    requested = 1,
  ): Promise<void> {
    const quota = await this.prisma.tenantQuota.findUnique({
      where: { tenantId_key: { key, tenantId } },
    });
    this.assertLimit(quota, key, currentUsage, requested);
  }

  async assertWithinTransaction(
    transaction: Prisma.TransactionClient,
    tenantId: string,
    key: TenantQuotaKey,
    currentUsage: (period: TenantQuotaPeriod) => Promise<number>,
    requested = 1,
  ): Promise<void> {
    await transaction.$queryRaw(Prisma.sql`
      SELECT pg_advisory_xact_lock(
        hashtextextended(${`tenant-quota:${tenantId}:${key}`}, 0)
      )::text AS "lock"
    `);
    const quota = await transaction.tenantQuota.findUnique({
      where: { tenantId_key: { key, tenantId } },
    });
    if (!quota?.enforced) return;
    const usage = await currentUsage(quota.period);
    this.assertLimit(quota, key, usage, requested);
  }

  private assertLimit(
    quota: { enforced: boolean; limit: number } | null,
    key: TenantQuotaKey,
    currentUsage: number,
    requested: number,
  ): void {
    if (!quota?.enforced) return;
    if (currentUsage + requested > quota.limit) {
      throw new ForbiddenException({
        code: 'TENANT_QUOTA_EXCEEDED',
        key,
        message: 'A quota contratada para este recurso foi atingida.',
      });
    }
  }
}
