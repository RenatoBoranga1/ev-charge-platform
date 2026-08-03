import { type RotatingSecret, type SecretName, SecretsProvider } from './secrets-provider';

type EnvironmentSource = Readonly<Record<string, string | undefined>>;

function keyId(value: string | undefined, fallback: string, name: string): string {
  const selected = value?.trim() || fallback;
  if (!/^[A-Za-z0-9._-]{1,64}$/.test(selected)) {
    throw new Error(`${name} must be a safe key identifier.`);
  }
  return selected;
}

function expiration(value: string | undefined, name: string): Date | undefined {
  if (!value) return undefined;
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    throw new Error(`${name} must be an ISO-8601 timestamp.`);
  }
  return parsed;
}

export class EnvironmentSecretsProvider extends SecretsProvider {
  constructor(private readonly source: EnvironmentSource = process.env) {
    super();
  }

  get(name: SecretName): string | undefined {
    return this.source[name]?.trim() || undefined;
  }

  getRotating(name: SecretName): RotatingSecret | undefined {
    const current = this.get(name);
    if (!current) return undefined;

    const previousValue = this.source[`${name}_PREVIOUS`]?.trim() || undefined;
    const previousExpiresAt = expiration(
      this.source[`${name}_PREVIOUS_EXPIRES_AT`],
      `${name}_PREVIOUS_EXPIRES_AT`,
    );
    if (Boolean(previousValue) !== Boolean(previousExpiresAt)) {
      throw new Error(
        `${name}_PREVIOUS and ${name}_PREVIOUS_EXPIRES_AT must be configured together.`,
      );
    }

    return {
      current: {
        keyId: keyId(this.source[`${name}_KEY_ID`], 'current', `${name}_KEY_ID`),
        value: current,
      },
      ...(previousValue && previousExpiresAt
        ? {
            previous: {
              expiresAt: previousExpiresAt,
              keyId: keyId(
                this.source[`${name}_PREVIOUS_KEY_ID`],
                'previous',
                `${name}_PREVIOUS_KEY_ID`,
              ),
              value: previousValue,
            },
          }
        : {}),
    };
  }
}
