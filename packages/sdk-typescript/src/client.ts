import type {
  ChargingSession,
  Connector,
  CursorPage,
  ListOptions,
  Payment,
  RemoteCommand,
  SolisClientOptions,
  Station,
} from './types';
import { SolisApiError } from './types';

interface TokenResponse {
  access_token: string;
  expires_in: number;
  token_type: 'Bearer';
}

function query(values: object): string {
  const parameters = new URLSearchParams();
  for (const [key, value] of Object.entries(values)) {
    if (typeof value === 'string' || typeof value === 'number') {
      parameters.set(key, String(value));
    }
  }
  const serialized = parameters.toString();
  return serialized ? `?${serialized}` : '';
}

function delay(milliseconds: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

export class SolisClient {
  private readonly baseUrl: string;
  private readonly fetcher: typeof globalThis.fetch;
  private readonly maximumRetries: number;
  private accessToken?: { expiresAt: number; value: string };
  private tokenPromise?: Promise<string>;

  constructor(private readonly options: SolisClientOptions) {
    this.baseUrl = options.baseUrl.replace(/\/$/, '');
    this.fetcher = options.fetch ?? globalThis.fetch;
    this.maximumRetries = options.maximumRetries ?? 2;
  }

  listStations(options: ListOptions & { city?: string; status?: string } = {}) {
    return this.request<CursorPage<Station>>(`/v1/public/stations${query(options)}`);
  }

  getStation(id: string) {
    return this.request<Station>(`/v1/public/stations/${encodeURIComponent(id)}`);
  }

  listConnectors(options: ListOptions & { status?: string } = {}) {
    return this.request<CursorPage<Connector>>(`/v1/public/connectors${query(options)}`);
  }

  listChargingSessions(options: ListOptions & { stationId?: string } = {}) {
    return this.request<CursorPage<ChargingSession>>(`/v1/public/charging-sessions${query(options)}`);
  }

  getChargingSession(id: string) {
    return this.request<ChargingSession>(`/v1/public/charging-sessions/${encodeURIComponent(id)}`);
  }

  listPayments(options: ListOptions & { status?: string } = {}) {
    return this.request<CursorPage<Payment>>(`/v1/public/payments${query(options)}`);
  }

  createRemoteCommand(input: {
    chargingSessionId: string;
    idempotencyKey: string;
    reason: string;
    type: 'REMOTE_START' | 'REMOTE_STOP';
  }) {
    return this.request<RemoteCommand>('/v1/public/remote-commands', {
      body: JSON.stringify({
        chargingSessionId: input.chargingSessionId,
        reason: input.reason,
        type: input.type,
      }),
      headers: { 'Idempotency-Key': input.idempotencyKey },
      method: 'POST',
    }, true);
  }

  async *iterateStations(options: Omit<ListOptions, 'cursor'> & { city?: string; status?: string } = {}) {
    let cursor: string | undefined;
    do {
      const page = await this.listStations({ ...options, cursor });
      for (const station of page.data) yield station;
      cursor = page.meta.nextCursor ?? undefined;
    } while (cursor);
  }

  private async token(force = false): Promise<string> {
    if (!force && this.accessToken && this.accessToken.expiresAt > Date.now() + 30_000) {
      return this.accessToken.value;
    }
    if (this.tokenPromise) return this.tokenPromise;
    this.tokenPromise = (async () => {
      const response = await this.fetcher(`${this.baseUrl}/v1/m2m/token`, {
        body: JSON.stringify({
          client_id: this.options.clientId,
          client_secret: this.options.clientSecret,
          grant_type: 'client_credentials',
        }),
        headers: { 'content-type': 'application/json' },
        method: 'POST',
      });
      if (!response.ok) throw await this.error(response);
      const token = await response.json() as TokenResponse;
      this.accessToken = {
        expiresAt: Date.now() + token.expires_in * 1_000,
        value: token.access_token,
      };
      return token.access_token;
    })().finally(() => {
      this.tokenPromise = undefined;
    });
    return this.tokenPromise;
  }

  private async request<T>(path: string, init: RequestInit = {}, idempotentWrite = false): Promise<T> {
    for (let attempt = 0; ; attempt += 1) {
      const headers = new Headers(init.headers);
      headers.set('authorization', `Bearer ${await this.token()}`);
      if (init.body) headers.set('content-type', 'application/json');
      let response: Response;
      try {
        response = await this.fetcher(`${this.baseUrl}${path}`, { ...init, headers });
      } catch (error) {
        if (attempt >= this.maximumRetries || (init.method && init.method !== 'GET' && !idempotentWrite)) {
          throw error;
        }
        await delay(100 * 2 ** attempt);
        continue;
      }
      if (response.status === 401 && attempt === 0) {
        this.accessToken = undefined;
        await this.token(true);
        continue;
      }
      const retryable = response.status === 429 || response.status >= 500;
      if (retryable && attempt < this.maximumRetries && (!init.method || init.method === 'GET' || idempotentWrite)) {
        const retryAfter = Number(response.headers.get('retry-after'));
        await delay(Number.isFinite(retryAfter) ? retryAfter * 1_000 : 100 * 2 ** attempt);
        continue;
      }
      if (!response.ok) throw await this.error(response);
      return await response.json() as T;
    }
  }

  private async error(response: Response): Promise<SolisApiError> {
    const body = await response.json().catch(() => ({})) as {
      code?: string;
      correlationId?: string;
      message?: string | string[];
    };
    const message = Array.isArray(body.message)
      ? body.message.join(' ')
      : body.message ?? 'Solis API request failed.';
    return new SolisApiError(response.status, body.code ?? `HTTP_${response.status}`, message, body.correlationId);
  }
}
