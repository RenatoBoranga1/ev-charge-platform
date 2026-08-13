import { NotFoundException } from '@nestjs/common';

import { TenantConfigurationService } from '../src/admin/enterprise/tenant-configuration.service';

describe('TenantConfigurationService isolation', () => {
  const domainFindFirst = jest.fn();
  const featureFindUnique = jest.fn();
  const featureUpdateMany = jest.fn();
  const auditRecord = jest.fn();
  const transaction = jest.fn(async (callback: (transactionClient: unknown) => Promise<unknown>) =>
    callback({ tenantFeatureFlag: { updateMany: featureUpdateMany } }),
  );
  const service = new TenantConfigurationService(
    {
      $transaction: transaction,
      tenantDomain: { findFirst: domainFindFirst },
      tenantFeatureFlag: { findUnique: featureFindUnique },
    } as never,
    { record: auditRecord } as never,
  );

  beforeEach(() => jest.clearAllMocks());

  it('does not update a domain that belongs to another tenant', async () => {
    domainFindFirst.mockResolvedValue(null);
    await expect(
      service.updateDomain(
        'tenant-a',
        'domain-b',
        { status: 'ACTIVE', version: 1 },
        { correlationId: 'correlation', userId: 'admin-a' },
      ),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(domainFindFirst).toHaveBeenCalledWith({
      where: { deletedAt: null, id: 'domain-b', tenantId: 'tenant-a' },
    });
    expect(transaction).not.toHaveBeenCalled();
  });

  it('uses the trusted tenant in both feature lookup and optimistic update', async () => {
    featureFindUnique.mockResolvedValue({ id: 'feature-a', version: 2 });
    featureUpdateMany.mockResolvedValue({ count: 1 });
    jest.spyOn(service, 'overview').mockResolvedValue({} as never);

    await service.updateFeature(
      'tenant-a',
      'SUPPORT',
      { enabled: false, version: 2 },
      { correlationId: 'correlation', userId: 'admin-a' },
    );

    expect(featureFindUnique).toHaveBeenCalledWith({
      where: { tenantId_key: { key: 'SUPPORT', tenantId: 'tenant-a' } },
    });
    expect(featureUpdateMany).toHaveBeenCalledWith({
      data: { enabled: false, version: { increment: 1 } },
      where: { key: 'SUPPORT', tenantId: 'tenant-a', version: 2 },
    });
    expect(auditRecord).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'TENANT_FEATURE_FLAG_UPDATED', tenantId: 'tenant-a' }),
      expect.anything(),
    );
  });
});
