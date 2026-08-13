export interface CursorPage<T> {
  data: T[];
  meta: { hasMore: boolean; nextCursor: string | null };
}

export interface ListOptions {
  cursor?: string;
  limit?: number;
  sort?: 'asc' | 'desc';
}

export interface Station {
  city: string;
  country: string;
  id: string;
  latitude: string;
  longitude: string;
  name: string;
  state: string;
  status: string;
}

export interface Connector {
  code: string;
  currentType: string;
  id: string;
  maximumPowerKw: string;
  plugType: string;
  status: string;
}

export interface ChargingSession {
  connectorId: string;
  energyKwh: string | null;
  id: string;
  stationId: string;
  status: string;
  totalAmount: string | null;
}

export interface Payment {
  amountMinor: number;
  chargingSessionId: string | null;
  currency: string;
  id: string;
  status: string;
}

export interface RemoteCommand {
  id: string;
  status: string;
  type: 'REMOTE_START' | 'REMOTE_STOP';
}

export interface SolisClientOptions {
  baseUrl: string;
  clientId: string;
  clientSecret: string;
  fetch?: typeof globalThis.fetch;
  maximumRetries?: number;
}

export class SolisApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly correlationId?: string,
  ) {
    super(message);
    this.name = 'SolisApiError';
  }
}
