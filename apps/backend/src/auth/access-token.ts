import type { JwtService } from '@nestjs/jwt';

import type { AccessPrincipal } from './auth-user';
import { environment } from '../config/environment';
import { activeSecretVersions, type RotatingSecret } from '../config/secrets/secrets-provider';

export async function verifyAccessToken(
  jwt: JwtService,
  token: string,
  secrets: RotatingSecret = environment.jwtAccessSecrets,
): Promise<AccessPrincipal> {
  let failure: unknown;
  for (const version of activeSecretVersions(secrets)) {
    try {
      return await jwt.verifyAsync<AccessPrincipal>(token, {
        algorithms: ['HS256'],
        secret: version.value,
      });
    } catch (error) {
      failure = error;
    }
  }
  throw failure instanceof Error ? failure : new Error('JWT verification failed.');
}
