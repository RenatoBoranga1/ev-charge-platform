import { isIP } from 'node:net';
import { domainToASCII } from 'node:url';

import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type {
  TenantCompanyConfiguration,
  TenantFeatureKey,
  TenantQuotaKey,
} from '@solis/admin-contracts';
import { Prisma } from '@solis/database';

import { PrismaService } from '../../database/prisma.service';
import { AdminAuditService } from '../audit/admin-audit.service';
import type {
  CreateTenantDomainDto,
  UpdateTenantBrandingDto,
  UpdateTenantCompanyDto,
  UpdateTenantDomainDto,
  UpdateTenantFeatureDto,
  UpdateTenantQuotaDto,
} from './tenant-configuration.dto';

export interface TenantConfigurationActionContext {
  correlationId: string;
  ipAddress?: string;
  userAgent?: string;
  userId: string;
}

const defaultBranding = {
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
  version: 0,
} as const;

function nullableTrimmed(value: string | null | undefined): string | null {
  const normalized = value?.trim();
  return normalized ? normalized : null;
}

function jsonObject(value: Prisma.JsonValue | null): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value
    : {};
}

function configurationSection(value: Prisma.JsonValue | null): {
  address: string | null;
  registrationNumber: string | null;
  websiteUrl: string | null;
} {
  const object = jsonObject(value);
  return {
    address: typeof object.address === 'string' ? object.address : null,
    registrationNumber:
      typeof object.registrationNumber === 'string'
        ? object.registrationNumber
        : null,
    websiteUrl:
      typeof object.websiteUrl === 'string' ? object.websiteUrl : null,
  };
}

function supportSection(value: Prisma.JsonValue | null): {
  email: string | null;
  phone: string | null;
  websiteUrl: string | null;
} {
  const object = jsonObject(value);
  return {
    email: typeof object.email === 'string' ? object.email : null,
    phone: typeof object.phone === 'string' ? object.phone : null,
    websiteUrl:
      typeof object.websiteUrl === 'string' ? object.websiteUrl : null,
  };
}

function normalizeHostname(raw: string): string {
  const candidate = raw.trim().toLowerCase().replace(/\.$/, '');
  if (
    candidate.includes('://') ||
    candidate.includes('/') ||
    candidate.includes('\\') ||
    candidate.includes(':') ||
    candidate.includes('*')
  ) {
    throw new BadRequestException('Informe somente um hostname, sem protocolo, porta ou caminho.');
  }
  const hostname = domainToASCII(candidate);
  const valid =
    hostname.length >= 4 &&
    hostname.length <= 253 &&
    hostname.includes('.') &&
    hostname !== 'localhost' &&
    isIP(hostname) === 0 &&
    hostname
      .split('.')
      .every(
        (label) =>
          label.length > 0 &&
          label.length <= 63 &&
          /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(label),
      );
  if (!valid) throw new BadRequestException('Hostname inválido.');
  return hostname;
}

function relativeLuminance(color: string): number {
  const channels = [1, 3, 5].map((index) => Number.parseInt(color.slice(index, index + 2), 16) / 255);
  const [red = 0, green = 0, blue = 0] = channels.map((channel) =>
    channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4,
  );
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

function contrastRatio(first: string, second: string): number {
  const high = Math.max(relativeLuminance(first), relativeLuminance(second));
  const low = Math.min(relativeLuminance(first), relativeLuminance(second));
  return (high + 0.05) / (low + 0.05);
}

function validateBranding(input: UpdateTenantBrandingDto): void {
  if (contrastRatio(input.primaryColor, '#FFFFFF') < 3) {
    throw new BadRequestException('A cor primária precisa ter contraste mínimo de 3:1 com branco.');
  }
  if (contrastRatio(input.secondaryColor, '#FFFFFF') < 4.5) {
    throw new BadRequestException('A cor secundária precisa ter contraste mínimo de 4,5:1 com branco.');
  }
  if (contrastRatio(input.accentColor, '#111827') < 3) {
    throw new BadRequestException('A cor de destaque precisa ter contraste mínimo de 3:1 com texto escuro.');
  }
}

@Injectable()
export class TenantConfigurationService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AdminAuditService,
  ) {}

  async overview(tenantId: string): Promise<TenantCompanyConfiguration> {
    const [tenant, users, operators, stations, activeSessions] = await Promise.all([
      this.prisma.tenant.findFirst({
        include: {
          branding: true,
          domains: {
            orderBy: [{ isPrimary: 'desc' }, { hostname: 'asc' }],
            where: { deletedAt: null },
          },
          featureFlags: { orderBy: { key: 'asc' } },
          quotas: { orderBy: { key: 'asc' } },
        },
        where: { deletedAt: null, id: tenantId },
      }),
      this.prisma.user.count({ where: { deletedAt: null, tenantId } }),
      this.prisma.operatorMembership.count({ where: { deletedAt: null, tenantId } }),
      this.prisma.station.count({ where: { deletedAt: null, tenantId } }),
      this.prisma.chargingSession.count({
        where: {
          deletedAt: null,
          status: { in: ['AUTHORIZED', 'CHARGING', 'PENDING', 'STARTING', 'STOPPING'] },
          tenantId,
        },
      }),
    ]);
    if (!tenant) throw new NotFoundException('Empresa não encontrada.');
    const branding = tenant.branding ?? {
      ...defaultBranding,
      commercialName: tenant.name,
    };
    return {
      branding: {
        accentColor: branding.accentColor,
        commercialName: branding.commercialName ?? tenant.name,
        defaultTheme: branding.defaultTheme as 'DARK' | 'LIGHT' | 'SYSTEM',
        faviconUrl: branding.faviconUrl,
        loginSubtitle: branding.loginSubtitle,
        loginTitle: branding.loginTitle,
        logoUrl: branding.logoUrl,
        primaryColor: branding.primaryColor,
        secondaryColor: branding.secondaryColor,
        sustainabilityColor: branding.sustainabilityColor,
        symbolUrl: branding.symbolUrl,
        version: branding.version,
      },
      currency: tenant.currency,
      domains: tenant.domains.map((domain) => ({
        hostname: domain.hostname,
        id: domain.id,
        isPrimary: domain.isPrimary,
        status: domain.status,
        verifiedAt: domain.verifiedAt?.toISOString() ?? null,
        version: domain.version,
      })),
      features: tenant.featureFlags.map((feature) => ({
        enabled: feature.enabled,
        key: feature.key,
        version: feature.version,
      })),
      id: tenant.id,
      institutional: configurationSection(tenant.institutionalSettings),
      legalName: tenant.legalName,
      locale: tenant.locale,
      name: tenant.name,
      quotas: tenant.quotas.map((quota) => ({
        enforced: quota.enforced,
        key: quota.key,
        limit: quota.limit,
        period: quota.period,
        usage: {
          AI_REQUESTS: 0,
          CHARGING_SESSIONS: activeSessions,
          OPERATORS: operators,
          PUBLIC_API_REQUESTS: 0,
          REPORT_EXPORTS: 0,
          STATIONS: stations,
          USERS: users,
          WEBHOOK_ENDPOINTS: 0,
        }[quota.key],
        version: quota.version,
        warningThresholdPercent: quota.warningThresholdPercent,
      })),
      slug: tenant.slug,
      support: supportSection(tenant.supportConfiguration),
      timezone: tenant.timezone,
      version: tenant.version,
    };
  }

  async updateCompany(
    tenantId: string,
    input: UpdateTenantCompanyDto,
    context: TenantConfigurationActionContext,
  ): Promise<TenantCompanyConfiguration> {
    this.validateLocaleTimezoneCurrency(input);
    const before = await this.prisma.tenant.findFirst({ where: { deletedAt: null, id: tenantId } });
    if (!before) throw new NotFoundException('Empresa não encontrada.');
    await this.prisma.$transaction(async (transaction) => {
      const result = await transaction.tenant.updateMany({
        data: {
          currency: input.currency.trim().toUpperCase(),
          institutionalSettings: {
            address: nullableTrimmed(input.institutional.address),
            registrationNumber: nullableTrimmed(input.institutional.registrationNumber),
            websiteUrl: nullableTrimmed(input.institutional.websiteUrl),
          },
          legalName: nullableTrimmed(input.legalName),
          locale: input.locale.trim(),
          name: input.name.trim(),
          supportConfiguration: {
            email: nullableTrimmed(input.support.email)?.toLowerCase() ?? null,
            phone: nullableTrimmed(input.support.phone),
            websiteUrl: nullableTrimmed(input.support.websiteUrl),
          },
          timezone: input.timezone.trim(),
          version: { increment: 1 },
        },
        where: { deletedAt: null, id: tenantId, version: input.version },
      });
      if (result.count !== 1) throw new ConflictException('A configuração foi alterada por outra sessão.');
      await this.audit.record({
        action: 'TENANT_CONFIGURATION_UPDATED',
        after: input,
        before,
        correlationId: context.correlationId,
        entityId: tenantId,
        entityType: 'Tenant',
        ipAddress: context.ipAddress,
        tenantId,
        userAgent: context.userAgent,
        userId: context.userId,
      }, transaction);
    });
    return this.overview(tenantId);
  }

  async updateBranding(
    tenantId: string,
    input: UpdateTenantBrandingDto,
    context: TenantConfigurationActionContext,
  ): Promise<TenantCompanyConfiguration> {
    validateBranding(input);
    const before = await this.prisma.tenantBranding.findUnique({ where: { tenantId } });
    await this.prisma.$transaction(async (transaction) => {
      if (!before) {
        if (input.version !== 0) throw new ConflictException('A identidade visual foi alterada por outra sessão.');
        await transaction.tenantBranding.create({
          data: {
            accentColor: input.accentColor.toUpperCase(),
            commercialName: input.commercialName.trim(),
            defaultTheme: input.defaultTheme,
            faviconUrl: nullableTrimmed(input.faviconUrl),
            loginSubtitle: nullableTrimmed(input.loginSubtitle),
            loginTitle: nullableTrimmed(input.loginTitle),
            logoUrl: nullableTrimmed(input.logoUrl),
            primaryColor: input.primaryColor.toUpperCase(),
            secondaryColor: input.secondaryColor.toUpperCase(),
            sustainabilityColor: input.sustainabilityColor.toUpperCase(),
            symbolUrl: nullableTrimmed(input.symbolUrl),
            tenantId,
          },
        });
      } else {
        const result = await transaction.tenantBranding.updateMany({
          data: {
            accentColor: input.accentColor.toUpperCase(),
            commercialName: input.commercialName.trim(),
            defaultTheme: input.defaultTheme,
            faviconUrl: nullableTrimmed(input.faviconUrl),
            loginSubtitle: nullableTrimmed(input.loginSubtitle),
            loginTitle: nullableTrimmed(input.loginTitle),
            logoUrl: nullableTrimmed(input.logoUrl),
            primaryColor: input.primaryColor.toUpperCase(),
            secondaryColor: input.secondaryColor.toUpperCase(),
            sustainabilityColor: input.sustainabilityColor.toUpperCase(),
            symbolUrl: nullableTrimmed(input.symbolUrl),
            version: { increment: 1 },
          },
          where: { tenantId, version: input.version },
        });
        if (result.count !== 1) throw new ConflictException('A identidade visual foi alterada por outra sessão.');
      }
      await this.audit.record({
        action: 'TENANT_BRANDING_UPDATED', after: input, before,
        correlationId: context.correlationId, entityId: tenantId, entityType: 'TenantBranding',
        ipAddress: context.ipAddress, tenantId, userAgent: context.userAgent, userId: context.userId,
      }, transaction);
    });
    return this.overview(tenantId);
  }

  async createDomain(
    tenantId: string,
    input: CreateTenantDomainDto,
    context: TenantConfigurationActionContext,
  ): Promise<TenantCompanyConfiguration> {
    const hostname = normalizeHostname(input.hostname);
    try {
      await this.prisma.$transaction(async (transaction) => {
        const hasPrimary = await transaction.tenantDomain.count({
          where: { deletedAt: null, isPrimary: true, tenantId },
        });
        const isPrimary = input.isPrimary || hasPrimary === 0;
        if (isPrimary) {
          await transaction.tenantDomain.updateMany({
            data: { isPrimary: false, version: { increment: 1 } },
            where: { deletedAt: null, isPrimary: true, tenantId },
          });
        }
        const created = await transaction.tenantDomain.create({
          data: { hostname, isPrimary, status: 'PENDING', tenantId },
        });
        await this.audit.record({
          action: 'TENANT_DOMAIN_CREATED', after: created,
          correlationId: context.correlationId, entityId: created.id, entityType: 'TenantDomain',
          ipAddress: context.ipAddress, tenantId, userAgent: context.userAgent, userId: context.userId,
        }, transaction);
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new ConflictException('Este hostname não está disponível.');
      }
      throw error;
    }
    return this.overview(tenantId);
  }

  async updateDomain(
    tenantId: string,
    domainId: string,
    input: UpdateTenantDomainDto,
    context: TenantConfigurationActionContext,
  ): Promise<TenantCompanyConfiguration> {
    const before = await this.prisma.tenantDomain.findFirst({
      where: { deletedAt: null, id: domainId, tenantId },
    });
    if (!before) throw new NotFoundException('Domínio não encontrado.');
    if (before.isPrimary && input.status === 'DISABLED' && input.isPrimary !== false) {
      throw new BadRequestException('Defina outro domínio primário antes de desabilitar este.');
    }
    await this.prisma.$transaction(async (transaction) => {
      if (input.isPrimary) {
        await transaction.tenantDomain.updateMany({
          data: { isPrimary: false, version: { increment: 1 } },
          where: { deletedAt: null, id: { not: domainId }, isPrimary: true, tenantId },
        });
      }
      const result = await transaction.tenantDomain.updateMany({
        data: {
          isPrimary: input.isPrimary,
          status: input.status,
          verifiedAt: input.status === 'ACTIVE' ? (before.verifiedAt ?? new Date()) : undefined,
          version: { increment: 1 },
        },
        where: { deletedAt: null, id: domainId, tenantId, version: input.version },
      });
      if (result.count !== 1) throw new ConflictException('O domínio foi alterado por outra sessão.');
      await this.audit.record({
        action: 'TENANT_DOMAIN_UPDATED', after: input, before,
        correlationId: context.correlationId, entityId: domainId, entityType: 'TenantDomain',
        ipAddress: context.ipAddress, tenantId, userAgent: context.userAgent, userId: context.userId,
      }, transaction);
    });
    return this.overview(tenantId);
  }

  async updateFeature(
    tenantId: string,
    key: TenantFeatureKey,
    input: UpdateTenantFeatureDto,
    context: TenantConfigurationActionContext,
  ): Promise<TenantCompanyConfiguration> {
    const before = await this.prisma.tenantFeatureFlag.findUnique({ where: { tenantId_key: { key, tenantId } } });
    if (!before) throw new NotFoundException('Feature flag não encontrada.');
    await this.prisma.$transaction(async (transaction) => {
      const result = await transaction.tenantFeatureFlag.updateMany({
        data: { enabled: input.enabled, version: { increment: 1 } },
        where: { key, tenantId, version: input.version },
      });
      if (result.count !== 1) throw new ConflictException('A feature flag foi alterada por outra sessão.');
      await this.audit.record({
        action: 'TENANT_FEATURE_FLAG_UPDATED', after: input, before,
        correlationId: context.correlationId, entityId: before.id, entityType: 'TenantFeatureFlag',
        ipAddress: context.ipAddress, tenantId, userAgent: context.userAgent, userId: context.userId,
      }, transaction);
    });
    return this.overview(tenantId);
  }

  async updateQuota(
    tenantId: string,
    key: TenantQuotaKey,
    input: UpdateTenantQuotaDto,
    context: TenantConfigurationActionContext,
  ): Promise<TenantCompanyConfiguration> {
    const before = await this.prisma.tenantQuota.findUnique({ where: { tenantId_key: { key, tenantId } } });
    if (!before) throw new NotFoundException('Quota não encontrada.');
    await this.prisma.$transaction(async (transaction) => {
      const result = await transaction.tenantQuota.updateMany({
        data: {
          enforced: input.enforced,
          limit: input.limit,
          period: input.period,
          version: { increment: 1 },
          warningThresholdPercent: input.warningThresholdPercent,
        },
        where: { key, tenantId, version: input.version },
      });
      if (result.count !== 1) throw new ConflictException('A quota foi alterada por outra sessão.');
      await this.audit.record({
        action: 'TENANT_QUOTA_UPDATED', after: input, before,
        correlationId: context.correlationId, entityId: before.id, entityType: 'TenantQuota',
        ipAddress: context.ipAddress, tenantId, userAgent: context.userAgent, userId: context.userId,
      }, transaction);
    });
    return this.overview(tenantId);
  }

  private validateLocaleTimezoneCurrency(input: UpdateTenantCompanyDto): void {
    try {
      new Intl.DateTimeFormat(input.locale, { timeZone: input.timezone }).format();
      new Intl.NumberFormat(input.locale, {
        currency: input.currency.toUpperCase(),
        style: 'currency',
      }).format(1);
    } catch {
      throw new BadRequestException('Locale, timezone ou moeda inválidos.');
    }
  }
}
