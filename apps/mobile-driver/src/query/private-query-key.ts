import type { UserProfile } from '@/types/domain';

type SessionIdentity = Pick<UserProfile, 'id' | 'tenantId'> | null | undefined;

export function privateQueryKey(
  user: SessionIdentity,
  resource: string,
  ...parts: readonly unknown[]
) {
  return [
    'private',
    'tenant',
    user?.tenantId ?? 'anonymous-tenant',
    'user',
    user?.id ?? 'anonymous-user',
    resource,
    ...parts,
  ] as const;
}
