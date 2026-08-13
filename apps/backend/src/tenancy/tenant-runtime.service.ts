import { Injectable, NotFoundException } from '@nestjs/common';
import type { TenantRuntimeConfiguration } from '@solis/admin-contracts';
import { Prisma } from '@solis/database';

import { PrismaService } from '../database/prisma.service';

const solisBranding = {
  accentColor: '#FBC756',
  commercialName: 'Solis Plataformas',
  defaultTheme: 'SYSTEM',
  faviconUrl: null,
  loginSubtitle: 'Estações, recargas e pagamentos em um ambiente seguro e auditável.',
  loginTitle: 'Operação inteligente da rede Solis.',
  logoUrl: null,
  primaryColor: '#0057A8',
  secondaryColor: '#071A38',
  sustainabilityColor: '#66B032',
  symbolUrl: null,
} as const;

const colorPattern = /^#[0-9A-Fa-f]{6}$/;

function safeColor(value: string, fallback: string): string {
  return colorPattern.test(value) ? value.toUpperCase() : fallback;
}

function safeHttpsUrl(value: string | null): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' ? url.toString() : null;
  } catch {
    return null;
  }
}

function safeText(value: string | null, fallback: string | null, maximum: number): string | null {
  const normalized = value?.trim();
  return normalized && normalized.length <= maximum ? normalized : fallback;
}

function support(value: Prisma.JsonValue | null) {
  const configuration =
    value && typeof value === 'object' && !Array.isArray(value)
      ? value
      : {};
  return {
    email: typeof configuration.email === 'string' ? configuration.email : null,
    phone: typeof configuration.phone === 'string' ? configuration.phone : null,
    websiteUrl:
      typeof configuration.websiteUrl === 'string'
        ? configuration.websiteUrl
        : null,
  };
}

@Injectable()
export class TenantRuntimeService {
  constructor(private readonly prisma: PrismaService) {}

  async resolve(tenantId: string): Promise<TenantRuntimeConfiguration> {
    const tenant = await this.prisma.tenant.findFirst({
      include: {
        branding: true,
        featureFlags: { where: { enabled: true } },
      },
      where: { deletedAt: null, id: tenantId, status: 'ACTIVE' },
    });
    if (!tenant) throw new NotFoundException('Configuração da empresa não encontrada.');
    const branding = tenant.branding;
    return {
      branding: branding
        ? {
            accentColor: safeColor(branding.accentColor, solisBranding.accentColor),
            commercialName: safeText(branding.commercialName, tenant.name, 120) ?? tenant.name,
            defaultTheme: ['DARK', 'LIGHT', 'SYSTEM'].includes(branding.defaultTheme)
              ? (branding.defaultTheme as 'DARK' | 'LIGHT' | 'SYSTEM')
              : solisBranding.defaultTheme,
            faviconUrl: safeHttpsUrl(branding.faviconUrl),
            loginSubtitle: safeText(
              branding.loginSubtitle,
              solisBranding.loginSubtitle,
              240,
            ),
            loginTitle: safeText(branding.loginTitle, solisBranding.loginTitle, 120),
            logoUrl: safeHttpsUrl(branding.logoUrl),
            primaryColor: safeColor(branding.primaryColor, solisBranding.primaryColor),
            secondaryColor: safeColor(branding.secondaryColor, solisBranding.secondaryColor),
            sustainabilityColor: safeColor(
              branding.sustainabilityColor,
              solisBranding.sustainabilityColor,
            ),
            symbolUrl: safeHttpsUrl(branding.symbolUrl),
          }
        : { ...solisBranding, commercialName: tenant.name },
      enabledFeatures: tenant.featureFlags.map((feature) => feature.key),
      locale: tenant.locale,
      support: support(tenant.supportConfiguration),
      timezone: tenant.timezone,
    };
  }
}
