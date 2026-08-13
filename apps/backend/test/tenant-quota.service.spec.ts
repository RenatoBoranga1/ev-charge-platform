import { ForbiddenException } from '@nestjs/common';

import { TenantQuotaService } from '../src/tenancy/tenant-quota.service';

describe('TenantQuotaService', () => {
  const findUnique = jest.fn();
  const service = new TenantQuotaService({
    tenantQuota: { findUnique },
  } as never);

  beforeEach(() => jest.clearAllMocks());

  it('rejects an operation that would exceed the tenant quota', async () => {
    findUnique.mockResolvedValue({ enforced: true, limit: 2 });
    await expect(service.assertAvailable('tenant-a', 'STATIONS', 2)).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    expect(findUnique).toHaveBeenCalledWith({
      where: { tenantId_key: { key: 'STATIONS', tenantId: 'tenant-a' } },
    });
  });

  it('serializes quota checks per tenant and passes the configured period', async () => {
    const queryRaw = jest.fn().mockResolvedValue([]);
    const transactionFind = jest.fn().mockResolvedValue({
      enforced: true,
      limit: 10,
      period: 'MONTHLY',
    });
    const usage = jest.fn().mockResolvedValue(4);

    await expect(
      service.assertWithinTransaction(
        { $queryRaw: queryRaw, tenantQuota: { findUnique: transactionFind } } as never,
        'tenant-b',
        'REPORT_EXPORTS',
        usage,
      ),
    ).resolves.toBeUndefined();

    expect(queryRaw).toHaveBeenCalledTimes(1);
    expect(transactionFind).toHaveBeenCalledWith({
      where: { tenantId_key: { key: 'REPORT_EXPORTS', tenantId: 'tenant-b' } },
    });
    expect(usage).toHaveBeenCalledWith('MONTHLY');
  });
});
