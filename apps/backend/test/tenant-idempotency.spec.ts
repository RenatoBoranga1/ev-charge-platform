import { IdempotencyService } from '../src/common/idempotency.service';

describe('tenant idempotency namespaces', () => {
  it('allows the same client key in two tenant scopes without sharing a result', async () => {
    const values = new Map<string, string>();
    const client = {
      del: jest.fn((key: string) => Promise.resolve(Number(values.delete(key)))),
      get: jest.fn((key: string) => Promise.resolve(values.get(key) ?? null)),
      set: jest.fn(
        (key: string, value: string, _expiration: string, _ttl: number, mode?: string) => {
          if (mode === 'NX' && values.has(key)) return Promise.resolve(null);
          values.set(key, value);
          return Promise.resolve('OK');
        },
      ),
    };
    const service = new IdempotencyService({ client } as never);

    const resultA = await service.execute(
      'tenant:tenant-a:charging:start:user-1:session-1',
      'same-key',
      () => Promise.resolve({ tenant: 'A' }),
    );
    const resultB = await service.execute(
      'tenant:tenant-b:charging:start:user-1:session-1',
      'same-key',
      () => Promise.resolve({ tenant: 'B' }),
    );

    expect(resultA).toEqual({ tenant: 'A' });
    expect(resultB).toEqual({ tenant: 'B' });
    expect(
      [...values.keys()].filter((key) => key.startsWith('idempotency:result:')),
    ).toEqual(
      expect.arrayContaining([
        expect.stringContaining('tenant:tenant-a:'),
        expect.stringContaining('tenant:tenant-b:'),
      ]),
    );
  });
});
