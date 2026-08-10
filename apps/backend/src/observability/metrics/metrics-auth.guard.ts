import { CanActivate, type ExecutionContext, Injectable, NotFoundException, UnauthorizedException } from '@nestjs/common';

import { environment } from '../../config/environment';
import { matchesActiveSecret } from '../../config/secrets/secrets-provider';

@Injectable()
export class MetricsAuthGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    if (!environment.metricsEnabled) throw new NotFoundException();
    const secrets = environment.metricsAuthSecrets;
    if (!secrets) throw new NotFoundException();
    const authorization = context.switchToHttp().getRequest<{ header(name: string): string | undefined }>()
      .header('authorization');
    const [scheme, candidate] = authorization?.split(' ') ?? [];
    if (scheme !== 'Bearer' || !matchesActiveSecret(candidate, secrets)) {
      throw new UnauthorizedException({
        code: 'METRICS_AUTH_REQUIRED',
        message: 'Metrics authentication is required.',
      });
    }
    return true;
  }
}
