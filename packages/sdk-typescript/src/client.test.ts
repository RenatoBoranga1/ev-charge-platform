import { describe, expect, it, vi } from 'vitest';

import { SolisClient } from './client';
import { SolisApiError } from './types';

function json(value: unknown, status = 200, headers?: Record<string, string>) {
  return new Response(JSON.stringify(value), {
    headers: { 'content-type': 'application/json', ...headers },
    status,
  });
}

describe('SolisClient', () => {
  it('deduplicates token acquisition and derives every request from M2M credentials', async () => {
    const fetcher = vi.fn()
      .mockResolvedValueOnce(json({ access_token: 'token-a', expires_in: 900, token_type: 'Bearer' }))
      .mockImplementation(() => Promise.resolve(json({ data: [], meta: { hasMore: false, nextCursor: null } })));
    const client = new SolisClient({ baseUrl: 'https://api.example/', clientId: 'client', clientSecret: 'secret', fetch: fetcher });
    await Promise.all([client.listStations(), client.listConnectors()]);
    expect(fetcher.mock.calls.filter(([url]) => String(url).endsWith('/v1/m2m/token'))).toHaveLength(1);
    expect(JSON.stringify(fetcher.mock.calls)).not.toContain('tenantId');
  });

  it('retries an idempotent command safely with the same key', async () => {
    const fetcher = vi.fn()
      .mockResolvedValueOnce(json({ access_token: 'token-a', expires_in: 900, token_type: 'Bearer' }))
      .mockResolvedValueOnce(json({ code: 'BUSY', message: 'retry' }, 503))
      .mockResolvedValueOnce(json({ id: 'command-a', status: 'ACCEPTED', type: 'REMOTE_STOP' }, 201));
    const client = new SolisClient({ baseUrl: 'https://api.example', clientId: 'client', clientSecret: 'secret', fetch: fetcher, maximumRetries: 1 });
    const result = await client.createRemoteCommand({ chargingSessionId: 'session-a', idempotencyKey: 'stable-key', reason: 'Operator request', type: 'REMOTE_STOP' });
    expect(result.status).toBe('ACCEPTED');
    const commandCalls = fetcher.mock.calls.filter(([url]) => String(url).endsWith('/remote-commands'));
    expect(commandCalls).toHaveLength(2);
    expect(new Headers(commandCalls[0]?.[1]?.headers).get('idempotency-key')).toBe('stable-key');
    expect(new Headers(commandCalls[1]?.[1]?.headers).get('idempotency-key')).toBe('stable-key');
  });

  it('follows cursor pages without duplicating records', async () => {
    const fetcher = vi.fn()
      .mockResolvedValueOnce(json({ access_token: 'token-a', expires_in: 900, token_type: 'Bearer' }))
      .mockResolvedValueOnce(json({ data: [{ id: 'a', name: 'A' }], meta: { hasMore: true, nextCursor: 'a' } }))
      .mockResolvedValueOnce(json({ data: [{ id: 'b', name: 'B' }], meta: { hasMore: false, nextCursor: null } }));
    const client = new SolisClient({ baseUrl: 'https://api.example', clientId: 'client', clientSecret: 'secret', fetch: fetcher });
    const ids: string[] = [];
    for await (const station of client.iterateStations({ limit: 1 })) ids.push(station.id);
    expect(ids).toEqual(['a', 'b']);
    expect(String(fetcher.mock.calls.at(-1)?.[0])).toContain('cursor=a');
  });

  it('refreshes a rejected token once and preserves the authenticated request', async () => {
    const fetcher = vi.fn()
      .mockResolvedValueOnce(json({ access_token: 'expired', expires_in: 900, token_type: 'Bearer' }))
      .mockResolvedValueOnce(json({ code: 'TOKEN_REVOKED' }, 401))
      .mockResolvedValueOnce(json({ access_token: 'fresh', expires_in: 900, token_type: 'Bearer' }))
      .mockResolvedValueOnce(json({ id: 'station-a', name: 'A' }));
    const client = new SolisClient({ baseUrl: 'https://api.example', clientId: 'client', clientSecret: 'secret', fetch: fetcher });
    await expect(client.getStation('station/a')).resolves.toMatchObject({ id: 'station-a' });
    expect(fetcher).toHaveBeenCalledTimes(4);
    expect(String(fetcher.mock.calls.at(-1)?.[0])).toContain('station%2Fa');
    expect(new Headers(fetcher.mock.calls.at(-1)?.[1]?.headers).get('authorization')).toBe('Bearer fresh');
  });

  it('retries GET network and 429 failures with bounded backoff', async () => {
    vi.useFakeTimers();
    try {
      const fetcher = vi.fn()
        .mockResolvedValueOnce(json({ access_token: 'token-a', expires_in: 900, token_type: 'Bearer' }))
        .mockRejectedValueOnce(new TypeError('network'))
        .mockResolvedValueOnce(json({ code: 'RATE_LIMITED' }, 429, { 'retry-after': '0' }))
        .mockResolvedValueOnce(json({ data: [], meta: { hasMore: false, nextCursor: null } }));
      const client = new SolisClient({ baseUrl: 'https://api.example', clientId: 'client', clientSecret: 'secret', fetch: fetcher, maximumRetries: 2 });
      const pending = client.listPayments({ limit: 10, sort: 'asc', status: 'CAPTURED' });
      await vi.runAllTimersAsync();
      await expect(pending).resolves.toMatchObject({ data: [] });
      expect(String(fetcher.mock.calls.at(-1)?.[0])).toContain('status=CAPTURED');
    } finally {
      vi.useRealTimers();
    }
  });

  it('does not retry a non-idempotent write and surfaces typed API errors', async () => {
    const fetcher = vi.fn()
      .mockResolvedValueOnce(json({ access_token: 'token-a', expires_in: 900, token_type: 'Bearer' }))
      .mockResolvedValueOnce(json({
        code: 'INVALID_REQUEST',
        correlationId: 'correlation-a',
        message: ['Invalid', 'request'],
      }, 400));
    const client = new SolisClient({ baseUrl: 'https://api.example', clientId: 'client', clientSecret: 'secret', fetch: fetcher, maximumRetries: 2 });
    const error = await client.createRemoteCommand({
      chargingSessionId: 'session-a',
      idempotencyKey: 'stable-key',
      reason: 'Operator request',
      type: 'REMOTE_START',
    }).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(SolisApiError);
    expect(error).toMatchObject({
      code: 'INVALID_REQUEST',
      correlationId: 'correlation-a',
      message: 'Invalid request',
      status: 400,
    });
  });

  it('covers all stable resource helpers with cached authentication', async () => {
    const fetcher = vi.fn()
      .mockResolvedValueOnce(json({ access_token: 'token-a', expires_in: 900, token_type: 'Bearer' }))
      .mockImplementation(() => Promise.resolve(json({ data: [], meta: { hasMore: false, nextCursor: null } })));
    const client = new SolisClient({ baseUrl: 'https://api.example', clientId: 'client', clientSecret: 'secret', fetch: fetcher });
    await client.listChargingSessions({ stationId: 'station-a' });
    await client.getChargingSession('session-a');
    await client.listConnectors({ status: 'AVAILABLE' });
    expect(fetcher.mock.calls.map(([url]) => String(url))).toEqual(expect.arrayContaining([
      expect.stringContaining('charging-sessions?stationId=station-a'),
      expect.stringContaining('charging-sessions/session-a'),
      expect.stringContaining('connectors?status=AVAILABLE'),
    ]));
  });

  it('propagates token and terminal network failures without retrying forever', async () => {
    const tokenFailure = vi.fn().mockResolvedValue(json({ message: 'bad credentials' }, 401));
    const unauthorized = new SolisClient({ baseUrl: 'https://api.example', clientId: 'client', clientSecret: 'secret', fetch: tokenFailure });
    await expect(unauthorized.listStations()).rejects.toMatchObject({
      code: 'HTTP_401',
      message: 'bad credentials',
      status: 401,
    });

    const networkFailure = vi.fn()
      .mockResolvedValueOnce(json({ access_token: 'token-a', expires_in: 900, token_type: 'Bearer' }))
      .mockRejectedValueOnce(new TypeError('offline'));
    const client = new SolisClient({ baseUrl: 'https://api.example', clientId: 'client', clientSecret: 'secret', fetch: networkFailure, maximumRetries: 0 });
    await expect(client.getChargingSession('session-a')).rejects.toThrow('offline');
  });
});
