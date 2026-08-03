import { createCsrfToken, verifyCsrfToken } from '../src/admin/access/csrf-token';
import type { RotatingSecret } from '../src/config/secrets/secrets-provider';

const current: RotatingSecret = {
  current: { keyId: 'csrf-current', value: 'current-secret-value' },
};

describe('CSRF token rotation', () => {
  it('issues and validates a token with the current key ID', () => {
    const token = createCsrfToken(current, 'a'.repeat(43));

    expect(token.startsWith('csrf-current~')).toBe(true);
    expect(verifyCsrfToken(token, current)).toBe(true);
    expect(token).not.toContain(current.current.value);
  });

  it('accepts a valid previous key only inside its rotation window', () => {
    const previousOnly: RotatingSecret = {
      current: { keyId: 'csrf-previous', value: 'previous-secret-value' },
    };
    const token = createCsrfToken(previousOnly, 'b'.repeat(43));
    const rotating: RotatingSecret = {
      current: current.current,
      previous: {
        ...previousOnly.current,
        expiresAt: new Date('2026-08-10T00:00:00.000Z'),
      },
    };

    expect(verifyCsrfToken(token, rotating, new Date('2026-08-09T00:00:00.000Z'))).toBe(true);
    expect(verifyCsrfToken(token, rotating, new Date('2026-08-10T00:00:00.000Z'))).toBe(false);
  });

  it('uses the configured current secret by default', () => {
    const token = createCsrfToken();

    expect(verifyCsrfToken(token)).toBe(true);
  });

  it('rejects unknown, malformed and tampered tokens', () => {
    const token = createCsrfToken(current, 'c'.repeat(43));

    expect(verifyCsrfToken(token.replace('csrf-current', 'unknown'), current)).toBe(false);
    expect(verifyCsrfToken(`${token}x`, current)).toBe(false);
    expect(verifyCsrfToken('malformed', current)).toBe(false);
    expect(verifyCsrfToken('x'.repeat(513), current)).toBe(false);
    expect(verifyCsrfToken('csrf-current~short~signature', current)).toBe(false);
    expect(verifyCsrfToken(token + '~extra', current)).toBe(false);
    expect(verifyCsrfToken(undefined, current)).toBe(false);
  });
});
