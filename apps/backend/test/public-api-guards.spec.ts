import { HttpException, ServiceUnavailableException } from '@nestjs/common';
import type { ExecutionContext } from '@nestjs/common';

import { environment } from '../src/config/environment';
import { DistributedRateLimiterUnavailableError } from '../src/distributed/distributed-rate-limiter.service';
import { PublicApiFeatureGuard } from '../src/public-api/public-api-feature.guard';
import { PublicApiRateLimitGuard } from '../src/public-api/public-api-rate-limit.guard';

const tenantId = '20202020-2020-4020-8020-202020202020';
const serviceAccountId = '11111111-1111-4111-8111-111111111111';

function context(request: object): ExecutionContext {
  return {
    switchToHttp: () => ({ getRequest: () => request }),
  } as unknown as ExecutionContext;
}

describe('Public API guards', () => {
  const originalEnabled = environment.rateLimitEnabled;

  afterEach(() => {
    environment.rateLimitEnabled = originalEnabled;
    jest.restoreAllMocks();
  });

  it('enforces the tenant feature selected by the M2M principal', async () => {
    const findUnique = jest.fn().mockResolvedValue({ enabled: true });
    const guard = new PublicApiFeatureGuard({
      tenantFeatureFlag: { findUnique },
    } as never);
    await expect(
      guard.canActivate(context({ m2m: { tenantId } })),
    ).resolves.toBe(true);
    expect(findUnique).toHaveBeenCalledWith({
      where: { tenantId_key: { key: 'PUBLIC_API', tenantId } },
    });

    findUnique.mockResolvedValueOnce({ enabled: false });
    await expect(
      guard.canActivate(context({ m2m: { tenantId } })),
    ).rejects.toMatchObject({ response: { code: 'PUBLIC_API_DISABLED' } });
  });

  it('rate limits by tenant and Service Account and returns 429 fail-closed', async () => {
    environment.rateLimitEnabled = true;
    const consume = jest.fn().mockResolvedValue({
      isBlocked: true,
      timeToBlockExpire: 60,
      timeToExpire: 60,
      totalHits: 121,
    });
    const guard = new PublicApiRateLimitGuard({ consume } as never);
    await expect(
      guard.canActivate(
        context({ m2m: { sub: serviceAccountId, tenantId } }),
      ),
    ).rejects.toBeInstanceOf(HttpException);
    expect(consume).toHaveBeenCalledWith({
      key: `${tenantId}:${serviceAccountId}`,
      limit: environment.publicApiRateLimitPerMinute,
      scope: 'public_api',
      ttlMs: 60_000,
    });
  });

  it('fails closed when the distributed limiter is unavailable', async () => {
    environment.rateLimitEnabled = true;
    const guard = new PublicApiRateLimitGuard({
      consume: jest
        .fn()
        .mockRejectedValue(new DistributedRateLimiterUnavailableError()),
    } as never);
    await expect(
      guard.canActivate(
        context({ m2m: { sub: serviceAccountId, tenantId } }),
      ),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
  });
});
