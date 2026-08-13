import {
  M2MScope as DatabaseM2MScope,
} from '@solis/database';

import {
  fromDatabaseScopes,
  requestedScopes,
  toDatabaseScopes,
} from '../src/m2m/m2m-scope';

describe('M2M scope catalog', () => {
  it('maps the typed contract to database values without duplicates', () => {
    expect(toDatabaseScopes(['stations:read', 'stations:read', 'connectors:read', 'sessions:write', 'payments:read', 'reports:read'])).toEqual([
      DatabaseM2MScope.STATIONS_READ,
      DatabaseM2MScope.CONNECTORS_READ,
      DatabaseM2MScope.SESSIONS_WRITE,
      DatabaseM2MScope.PAYMENTS_READ,
      DatabaseM2MScope.REPORTS_READ,
    ]);
    expect(
      fromDatabaseScopes([
        DatabaseM2MScope.SESSIONS_READ,
        DatabaseM2MScope.RESERVATIONS_READ,
      ]),
    ).toEqual(['sessions:read', 'reservations:read']);
  });

  it('parses narrowing requests and fails closed for unknown scopes', () => {
    expect(requestedScopes(undefined)).toBeUndefined();
    expect(requestedScopes('  ')).toBeUndefined();
    expect(requestedScopes('stations:read stations:read')).toEqual(['stations:read']);
    expect(requestedScopes('stations:read payments:write')).toEqual([]);
  });
});
