import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { EnvironmentSecretsProvider } from '../src/config/secrets/environment-secrets.provider';
import { FileSecretsProvider } from '../src/config/secrets/file-secrets.provider';
import {
  activeSecretVersions,
  matchesActiveSecret,
  secretVersionByKeyId,
} from '../src/config/secrets/secrets-provider';

describe('SecretsProvider', () => {
  it('loads current and valid previous environment versions', () => {
    const provider = new EnvironmentSecretsProvider({
      JWT_ACCESS_SECRET: 'current-secret',
      JWT_ACCESS_SECRET_KEY_ID: 'jwt-2026-08',
      JWT_ACCESS_SECRET_PREVIOUS: 'previous-secret',
      JWT_ACCESS_SECRET_PREVIOUS_EXPIRES_AT: '2026-09-01T00:00:00.000Z',
      JWT_ACCESS_SECRET_PREVIOUS_KEY_ID: 'jwt-2026-07',
    });
    const secret = provider.getRotating('JWT_ACCESS_SECRET');

    expect(secret?.current.keyId).toBe('jwt-2026-08');
    expect(activeSecretVersions(secret!, new Date('2026-08-15T00:00:00.000Z'))).toHaveLength(2);
    expect(
      secretVersionByKeyId(secret!, 'jwt-2026-07', new Date('2026-08-15T00:00:00.000Z'))?.value,
    ).toBe('previous-secret');
  });

  it('excludes expired and unknown secret versions', () => {
    const secret = new EnvironmentSecretsProvider({
      JWT_ACCESS_SECRET: 'current-secret',
      JWT_ACCESS_SECRET_PREVIOUS: 'previous-secret',
      JWT_ACCESS_SECRET_PREVIOUS_EXPIRES_AT: '2026-07-01T00:00:00.000Z',
    }).getRotating('JWT_ACCESS_SECRET')!;

    expect(activeSecretVersions(secret, new Date('2026-08-01T00:00:00.000Z'))).toHaveLength(1);
    expect(
      secretVersionByKeyId(secret, 'missing', new Date('2026-06-01T00:00:00.000Z')),
    ).toBeUndefined();
  });

  it('requires complete, valid environment rotation metadata', () => {
    expect(() =>
      new EnvironmentSecretsProvider({
        JWT_ACCESS_SECRET: 'current',
        JWT_ACCESS_SECRET_PREVIOUS: 'previous',
      }).getRotating('JWT_ACCESS_SECRET'),
    ).toThrow('must be configured together');
    expect(() =>
      new EnvironmentSecretsProvider({
        JWT_ACCESS_SECRET: 'current',
        JWT_ACCESS_SECRET_PREVIOUS: 'previous',
        JWT_ACCESS_SECRET_PREVIOUS_EXPIRES_AT: 'tomorrow',
      }).getRotating('JWT_ACCESS_SECRET'),
    ).toThrow('ISO-8601');
    expect(() =>
      new EnvironmentSecretsProvider({
        JWT_ACCESS_SECRET: 'current',
        JWT_ACCESS_SECRET_KEY_ID: 'unsafe key',
      }).getRotating('JWT_ACCESS_SECRET'),
    ).toThrow('safe key identifier');
  });

  it('returns undefined when an environment secret is absent', () => {
    expect(new EnvironmentSecretsProvider({}).getRotating('JWT_ACCESS_SECRET')).toBeUndefined();
  });

  it('loads a file secret without placing its value in configuration', () => {
    const directory = mkdtempSync(join(tmpdir(), 'solis-secrets-'));
    writeFileSync(join(directory, 'JWT_ACCESS_SECRET'), 'current-file-secret\n');
    writeFileSync(join(directory, 'JWT_ACCESS_SECRET.key-id'), 'file-current');
    writeFileSync(join(directory, 'JWT_ACCESS_SECRET.previous'), 'previous-file-secret');
    writeFileSync(
      join(directory, 'JWT_ACCESS_SECRET.previous-expires-at'),
      '2099-01-01T00:00:00.000Z',
    );

    const secret = new FileSecretsProvider(directory).getRotating('JWT_ACCESS_SECRET');
    expect(secret?.current).toEqual({
      keyId: 'file-current',
      value: 'current-file-secret',
    });
    expect(secret?.previous?.keyId).toBe('previous');
  });

  it('uses safe file key defaults and returns undefined for missing values', () => {
    const directory = mkdtempSync(join(tmpdir(), 'solis-secrets-'));
    const provider = new FileSecretsProvider(directory);

    expect(provider.getRotating('JWT_ACCESS_SECRET')).toBeUndefined();
    writeFileSync(join(directory, 'JWT_ACCESS_SECRET'), 'current');
    expect(provider.getRotating('JWT_ACCESS_SECRET')?.current.keyId).toBe('current');
  });

  it('rejects incomplete or malformed file rotation metadata', () => {
    expect(() => new FileSecretsProvider('')).toThrow('SECRETS_FILE_DIRECTORY is required');

    const incomplete = mkdtempSync(join(tmpdir(), 'solis-secrets-'));
    writeFileSync(join(incomplete, 'JWT_ACCESS_SECRET'), 'current');
    writeFileSync(join(incomplete, 'JWT_ACCESS_SECRET.previous'), 'previous');
    expect(() => new FileSecretsProvider(incomplete).getRotating('JWT_ACCESS_SECRET')).toThrow(
      'must exist together',
    );

    const malformed = mkdtempSync(join(tmpdir(), 'solis-secrets-'));
    writeFileSync(join(malformed, 'JWT_ACCESS_SECRET'), 'current');
    writeFileSync(join(malformed, 'JWT_ACCESS_SECRET.previous'), 'previous');
    writeFileSync(join(malformed, 'JWT_ACCESS_SECRET.previous-expires-at'), 'not-a-date');
    expect(() => new FileSecretsProvider(malformed).getRotating('JWT_ACCESS_SECRET')).toThrow(
      'ISO-8601',
    );

    const unsafeKey = mkdtempSync(join(tmpdir(), 'solis-secrets-'));
    writeFileSync(join(unsafeKey, 'JWT_ACCESS_SECRET'), 'current');
    writeFileSync(join(unsafeKey, 'JWT_ACCESS_SECRET.key-id'), 'unsafe key');
    expect(() => new FileSecretsProvider(unsafeKey).getRotating('JWT_ACCESS_SECRET')).toThrow(
      'safe key identifier',
    );
  });

  it('matches current and valid previous values and revokes expired values', () => {
    const secret = new EnvironmentSecretsProvider({
      SIMULATOR_SECRET: 'current-simulator-secret',
      SIMULATOR_SECRET_PREVIOUS: 'previous-simulator-secret',
      SIMULATOR_SECRET_PREVIOUS_EXPIRES_AT: '2026-08-10T00:00:00.000Z',
    }).getRotating('SIMULATOR_SECRET')!;

    expect(matchesActiveSecret('current-simulator-secret', secret)).toBe(true);
    expect(
      matchesActiveSecret(
        'previous-simulator-secret',
        secret,
        new Date('2026-08-09T00:00:00.000Z'),
      ),
    ).toBe(true);
    expect(
      matchesActiveSecret(
        'previous-simulator-secret',
        secret,
        new Date('2026-08-10T00:00:00.000Z'),
      ),
    ).toBe(false);
    expect(matchesActiveSecret(undefined, secret)).toBe(false);
  });
});
