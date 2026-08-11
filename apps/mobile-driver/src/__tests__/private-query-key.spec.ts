import { privateQueryKey } from '@/query/private-query-key';

describe('private React Query namespaces', () => {
  it('separates the same resource for different tenants and users', () => {
    const keyA = privateQueryKey(
      { id: 'user-a', tenantId: 'tenant-a' },
      'vehicles',
    );
    const keyB = privateQueryKey(
      { id: 'user-b', tenantId: 'tenant-b' },
      'vehicles',
    );

    expect(keyA).toEqual([
      'private',
      'tenant',
      'tenant-a',
      'user',
      'user-a',
      'vehicles',
    ]);
    expect(keyB).not.toEqual(keyA);
  });
});
