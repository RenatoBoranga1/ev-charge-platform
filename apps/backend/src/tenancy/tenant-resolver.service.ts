import { Injectable } from '@nestjs/common';
import { isIP } from 'node:net';
import { domainToASCII } from 'node:url';

import { environment } from '../config/environment';
import { PrismaService } from '../database/prisma.service';
import type { TrustedTenantContext } from './tenant-context';

const localHostnames = new Set([
  '127.0.0.1',
  '::1',
  'backend',
  'host.docker.internal',
  'localhost',
]);

export function normalizeTenantHostname(value: string): string {
  const raw = value.trim().toLowerCase().replace(/\.$/, '');
  if (!raw || raw.length > 253 || /[\s/@]/.test(raw)) {
    throw new Error('Tenant hostname is invalid.');
  }
  const ascii = domainToASCII(raw);
  if (!ascii || ascii.length > 253) throw new Error('Tenant hostname is invalid.');
  if (isIP(ascii)) return ascii;
  const labels = ascii.split('.');
  if (
    labels.some(
      (label) =>
        !label ||
        label.length > 63 ||
        !/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(label),
    )
  ) {
    throw new Error('Tenant hostname is invalid.');
  }
  return ascii;
}

@Injectable()
export class TenantResolverService {
  constructor(private readonly prisma: PrismaService) {}

  async resolveHostname(hostname: string): Promise<TrustedTenantContext | null> {
    let normalized: string;
    try {
      normalized = normalizeTenantHostname(hostname);
    } catch {
      return null;
    }

    const domain = await this.prisma.tenantDomain.findFirst({
      select: { tenant: { select: { id: true, slug: true } } },
      where: {
        deletedAt: null,
        hostname: normalized,
        status: 'ACTIVE',
        tenant: { deletedAt: null, status: 'ACTIVE' },
      },
    });
    if (domain) {
      return {
        binding: 'STRICT',
        slug: domain.tenant.slug,
        source: 'CUSTOM_DOMAIN',
        tenantId: domain.tenant.id,
      };
    }

    if (
      ['development', 'test'].includes(environment.nodeEnv) &&
      (localHostnames.has(normalized) || isIP(normalized) !== 0)
    ) {
      const tenant = await this.prisma.tenant.findFirst({
        select: { id: true, slug: true },
        where: {
          deletedAt: null,
          slug: environment.defaultTenantSlug,
          status: 'ACTIVE',
        },
      });
      return tenant
        ? {
            binding: 'FALLBACK',
            slug: tenant.slug,
            source: 'DEVELOPMENT_DEFAULT',
            tenantId: tenant.id,
          }
        : null;
    }
    return null;
  }
}
