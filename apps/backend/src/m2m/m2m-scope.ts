import { SetMetadata } from '@nestjs/common';
import { m2mScopes, type M2MScope } from '@solis/admin-contracts';
import { M2MScope as DatabaseM2MScope } from '@solis/database';

export const m2mScopesMetadata = 'solis:m2m-scopes';

export const RequireM2MScopes = (
  ...scopes: M2MScope[]
): MethodDecorator & ClassDecorator => SetMetadata(m2mScopesMetadata, scopes);

const databaseByContract: Record<M2MScope, DatabaseM2MScope> = {
  'connectors:read': DatabaseM2MScope.CONNECTORS_READ,
  'payments:read': DatabaseM2MScope.PAYMENTS_READ,
  'reports:read': DatabaseM2MScope.REPORTS_READ,
  'reservations:read': DatabaseM2MScope.RESERVATIONS_READ,
  'sessions:read': DatabaseM2MScope.SESSIONS_READ,
  'sessions:write': DatabaseM2MScope.SESSIONS_WRITE,
  'stations:read': DatabaseM2MScope.STATIONS_READ,
};

export function toDatabaseScopes(scopes: readonly M2MScope[]): DatabaseM2MScope[] {
  return [...new Set(scopes)].map((scope) => databaseByContract[scope]);
}

export function fromDatabaseScopes(scopes: readonly DatabaseM2MScope[]): M2MScope[] {
  const contractByDatabase = new Map(
    Object.entries(databaseByContract).map(([contract, database]) => [database, contract as M2MScope]),
  );
  return scopes.map((scope) => {
    const contract = contractByDatabase.get(scope);
    if (!contract) throw new Error(`Unsupported M2M scope: ${scope}`);
    return contract;
  });
}

export function requestedScopes(value: string | undefined): M2MScope[] | undefined {
  if (value === undefined || value.trim() === '') return undefined;
  const requested = [...new Set(value.trim().split(/\s+/))];
  if (requested.some((scope) => !m2mScopes.includes(scope as M2MScope))) return [];
  return requested as M2MScope[];
}
