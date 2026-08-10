import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { type RotatingSecret, type SecretName, SecretsProvider } from './secrets-provider';

function readOptional(path: string): string | undefined {
  if (!existsSync(path)) return undefined;
  return readFileSync(path, 'utf8').trim() || undefined;
}

function fileKeyId(value: string | undefined, fallback: string, name: string): string {
  const selected = value ?? fallback;
  if (!/^[A-Za-z0-9._-]{1,64}$/.test(selected)) {
    throw new Error(name + ' must contain a safe key identifier.');
  }
  return selected;
}

export class FileSecretsProvider extends SecretsProvider {
  constructor(private readonly directory: string) {
    super();
    if (!directory.trim()) {
      throw new Error('SECRETS_FILE_DIRECTORY is required for the file provider.');
    }
  }

  get(name: SecretName): string | undefined {
    return readOptional(join(this.directory, name));
  }

  getRotating(name: SecretName): RotatingSecret | undefined {
    const current = this.get(name);
    if (!current) return undefined;
    const previous = readOptional(join(this.directory, `${name}.previous`));
    const expiresAt = readOptional(join(this.directory, `${name}.previous-expires-at`));
    if (Boolean(previous) !== Boolean(expiresAt)) {
      throw new Error(`${name}.previous and ${name}.previous-expires-at must exist together.`);
    }
    const parsedExpiration = expiresAt ? new Date(expiresAt) : undefined;
    if (parsedExpiration && Number.isNaN(parsedExpiration.getTime())) {
      throw new Error(`${name}.previous-expires-at must contain an ISO-8601 timestamp.`);
    }
    return {
      current: {
        keyId: fileKeyId(
          readOptional(join(this.directory, `${name}.key-id`)),
          'current',
          `${name}.key-id`,
        ),
        value: current,
      },
      ...(previous && parsedExpiration
        ? {
            previous: {
              expiresAt: parsedExpiration,
              keyId: fileKeyId(
                readOptional(join(this.directory, `${name}.previous-key-id`)),
                'previous',
                `${name}.previous-key-id`,
              ),
              value: previous,
            },
          }
        : {}),
    };
  }
}
