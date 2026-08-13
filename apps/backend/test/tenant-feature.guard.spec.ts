import { ForbiddenException } from '@nestjs/common';

import { TenantFeatureGuard } from '../src/tenancy/tenant-feature.guard';

describe('TenantFeatureGuard', () => {
  const getAllAndMerge = jest.fn();
  const count = jest.fn();
  const guard = new TenantFeatureGuard(
    { getAllAndMerge } as never,
    { tenantFeatureFlag: { count } } as never,
  );
  const context = {
    getClass: jest.fn(),
    getHandler: jest.fn(),
    switchToHttp: () => ({
      getRequest: () => ({ user: { tenantId: 'tenant-a' } }),
    }),
  } as never;

  beforeEach(() => jest.clearAllMocks());

  it('checks enabled flags only inside the authenticated tenant', async () => {
    getAllAndMerge.mockReturnValue(['RESERVATIONS', 'SUPPORT']);
    count.mockResolvedValue(2);

    await expect(guard.canActivate(context)).resolves.toBe(true);
    expect(count).toHaveBeenCalledWith({
      where: {
        enabled: true,
        key: { in: ['RESERVATIONS', 'SUPPORT'] },
        tenantId: 'tenant-a',
      },
    });
  });

  it('denies a feature that is absent or disabled without a tenant fallback', async () => {
    getAllAndMerge.mockReturnValue(['WALLET']);
    count.mockResolvedValue(0);

    await expect(guard.canActivate(context)).rejects.toBeInstanceOf(ForbiddenException);
  });
});
