import { timingSafeEqual } from 'node:crypto';

export const secretNames = [
  'JWT_ACCESS_SECRET',
  'HISTORY_CURSOR_SECRET',
  'PAYMENT_WEBHOOK_SECRET',
  'SIMULATOR_SECRET',
  'CSRF_SECRET',
  'METRICS_AUTH_SECRET',
  'WEBHOOK_ENCRYPTION_KEY',
] as const;

export type SecretName = (typeof secretNames)[number];

export interface SecretVersion {
  expiresAt?: Date;
  keyId: string;
  value: string;
}

export interface RotatingSecret {
  current: SecretVersion;
  previous?: SecretVersion;
}

export abstract class SecretsProvider {
  abstract get(name: SecretName): string | undefined;
  abstract getRotating(name: SecretName): RotatingSecret | undefined;
}

export function matchesActiveSecret(
  candidate: string | undefined,
  secret: RotatingSecret,
  at = new Date(),
): boolean {
  if (!candidate) return false;
  const supplied = Buffer.from(candidate);
  return activeSecretVersions(secret, at).some((version) => {
    const expected = Buffer.from(version.value);
    return expected.length === supplied.length && timingSafeEqual(expected, supplied);
  });
}

export function activeSecretVersions(
  secret: RotatingSecret,
  at = new Date(),
): readonly SecretVersion[] {
  const versions = [secret.current];
  if (
    secret.previous &&
    secret.previous.expiresAt &&
    secret.previous.expiresAt.getTime() > at.getTime()
  ) {
    versions.push(secret.previous);
  }
  return versions;
}

export function secretVersionByKeyId(
  secret: RotatingSecret,
  keyId: string,
  at = new Date(),
): SecretVersion | undefined {
  return activeSecretVersions(secret, at).find((version) => version.keyId === keyId);
}
