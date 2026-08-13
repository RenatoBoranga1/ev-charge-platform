import { randomBytes } from 'node:crypto';

import { Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import type { M2MScope, M2MTokenResponse } from '@solis/admin-contracts';
import * as argon2 from 'argon2';

import { SafeLogger } from '../common/safe-logger';
import { environment } from '../config/environment';
import { PrismaService } from '../database/prisma.service';
import type { M2MTokenDto } from './dto/m2m.dto';
import { fromDatabaseScopes, requestedScopes } from './m2m-scope';

const invalidCredentials = 'Credenciais de cliente inválidas.';

@Injectable()
export class M2MAuthService {
  private readonly logger = new SafeLogger('m2m-auth');

  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
  ) {}

  async token(input: M2MTokenDto): Promise<M2MTokenResponse> {
    const credential = await this.prisma.serviceAccountCredential.findUnique({
      include: { serviceAccount: { include: { tenant: true } } },
      where: { clientId: input.client_id },
    });
    const now = new Date();
    const valid =
      credential?.status === 'ACTIVE' &&
      !credential.revokedAt &&
      (!credential.expiresAt || credential.expiresAt > now) &&
      credential.serviceAccount.status === 'ACTIVE' &&
      !credential.serviceAccount.revokedAt &&
      credential.serviceAccount.tenant.status === 'ACTIVE' &&
      !credential.serviceAccount.tenant.deletedAt &&
      (await this.matchesSecret(credential.secretHash, input.client_secret));
    if (!valid || !credential) {
      this.logger.event('warn', 'm2m.authentication.denied', {
        reason: 'invalid_credentials',
      });
      throw new UnauthorizedException(invalidCredentials);
    }

    const assigned = fromDatabaseScopes(credential.serviceAccount.scopes);
    const requested = requestedScopes(input.scope);
    if (requested?.length === 0 || requested?.some((scope) => !assigned.includes(scope))) {
      throw new UnauthorizedException(invalidCredentials);
    }
    const effective: M2MScope[] = requested ?? assigned;
    await this.prisma.$transaction([
      this.prisma.serviceAccountCredential.update({
        data: { lastUsedAt: now },
        where: { id: credential.id },
      }),
      this.prisma.serviceAccount.update({
        data: { lastUsedAt: now },
        where: { id: credential.serviceAccountId },
      }),
    ]);
    return {
      access_token: await this.jwt.signAsync(
        {
          credentialId: credential.id,
          principalType: 'SERVICE_ACCOUNT',
          scopes: effective,
          sub: credential.serviceAccountId,
          tenantId: credential.serviceAccount.tenantId,
        },
        {
          algorithm: 'HS256',
          expiresIn: environment.m2mAccessTtlSeconds,
          keyid: environment.jwtAccessSecrets.current.keyId,
          secret: environment.jwtAccessSecret,
        },
      ),
      expires_in: environment.m2mAccessTtlSeconds,
      scope: effective.join(' '),
      token_type: 'Bearer',
    };
  }

  generateCredential(): { clientId: string; clientSecret: string } {
    return {
      clientId: `solis_client_${randomBytes(24).toString('base64url')}`,
      clientSecret: `solis_secret_${randomBytes(48).toString('base64url')}`,
    };
  }

  hashSecret(secret: string): Promise<string> {
    return argon2.hash(secret, { type: argon2.argon2id });
  }

  private async matchesSecret(hash: string | undefined, secret: string): Promise<boolean> {
    if (!hash) {
      await argon2.hash(randomBytes(32));
      return false;
    }
    try {
      return await argon2.verify(hash, secret);
    } catch {
      return false;
    }
  }
}
