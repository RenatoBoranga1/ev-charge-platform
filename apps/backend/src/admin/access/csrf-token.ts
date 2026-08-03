import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

import { environment } from '../../config/environment';
import { type RotatingSecret, secretVersionByKeyId } from '../../config/secrets/secrets-provider';

function signature(payload: string, value: string): Buffer {
  return createHmac('sha256', value).update(payload).digest();
}

export function createCsrfToken(
  secret: RotatingSecret = environment.csrfSecret,
  nonce = randomBytes(32).toString('base64url'),
): string {
  const payload = `${secret.current.keyId}~${nonce}`;
  return `${payload}~${signature(payload, secret.current.value).toString('base64url')}`;
}

export function verifyCsrfToken(
  token: string | undefined,
  secret: RotatingSecret = environment.csrfSecret,
  at = new Date(),
): boolean {
  if (!token || token.length > 512) return false;
  const [keyId, nonce, encodedSignature, extra] = token.split('~');
  if (
    !keyId ||
    !nonce ||
    !encodedSignature ||
    extra ||
    !/^[A-Za-z0-9_-]{32,128}$/.test(nonce) ||
    !/^[A-Za-z0-9_-]{40,64}$/.test(encodedSignature)
  ) {
    return false;
  }
  const version = secretVersionByKeyId(secret, keyId, at);
  if (!version) return false;

  const expected = signature(`${keyId}~${nonce}`, version.value);
  const received = Buffer.from(encodedSignature, 'base64url');
  return expected.length === received.length && timingSafeEqual(expected, received);
}
