import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsEmail,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUrl,
  Length,
  Matches,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';
import { tenantFeatureKeys, tenantQuotaKeys } from '@solis/admin-contracts';
import type {
  TenantFeatureKey,
  TenantQuotaKey,
  TenantQuotaPeriod,
  TenantThemeMode,
} from '@solis/admin-contracts';

const colorPattern = /^#[0-9A-Fa-f]{6}$/;

export class InstitutionalConfigurationDto {
  @IsOptional()
  @IsString()
  @Length(2, 240)
  address?: string | null;

  @IsOptional()
  @IsString()
  @Length(2, 80)
  registrationNumber?: string | null;

  @IsOptional()
  @IsUrl({ protocols: ['https'], require_protocol: true })
  websiteUrl?: string | null;
}

export class SupportConfigurationDto {
  @IsOptional()
  @IsEmail()
  email?: string | null;

  @IsOptional()
  @IsString()
  @Length(8, 40)
  phone?: string | null;

  @IsOptional()
  @IsUrl({ protocols: ['https'], require_protocol: true })
  websiteUrl?: string | null;
}

export class UpdateTenantCompanyDto {
  @IsString()
  @Length(3, 3)
  currency!: string;

  @Type(() => InstitutionalConfigurationDto)
  @ValidateNested()
  institutional!: InstitutionalConfigurationDto;

  @IsOptional()
  @IsString()
  @Length(2, 180)
  legalName?: string | null;

  @IsString()
  @Length(2, 16)
  locale!: string;

  @IsString()
  @Length(2, 120)
  name!: string;

  @Type(() => SupportConfigurationDto)
  @ValidateNested()
  support!: SupportConfigurationDto;

  @IsString()
  @Length(2, 64)
  timezone!: string;

  @IsInt()
  @Min(1)
  version!: number;
}

export class UpdateTenantBrandingDto {
  @IsString()
  @Matches(colorPattern)
  accentColor!: string;

  @IsString()
  @Length(2, 120)
  commercialName!: string;

  @IsIn(['DARK', 'LIGHT', 'SYSTEM'])
  defaultTheme!: TenantThemeMode;

  @IsOptional()
  @IsUrl({ protocols: ['https'], require_protocol: true })
  faviconUrl?: string | null;

  @IsOptional()
  @IsString()
  @Length(2, 240)
  loginSubtitle?: string | null;

  @IsOptional()
  @IsString()
  @Length(2, 120)
  loginTitle?: string | null;

  @IsOptional()
  @IsUrl({ protocols: ['https'], require_protocol: true })
  logoUrl?: string | null;

  @IsString()
  @Matches(colorPattern)
  primaryColor!: string;

  @IsString()
  @Matches(colorPattern)
  secondaryColor!: string;

  @IsString()
  @Matches(colorPattern)
  sustainabilityColor!: string;

  @IsOptional()
  @IsUrl({ protocols: ['https'], require_protocol: true })
  symbolUrl?: string | null;

  @IsInt()
  @Min(0)
  version!: number;
}

export class CreateTenantDomainDto {
  @IsString()
  @Length(4, 253)
  hostname!: string;

  @IsBoolean()
  @IsOptional()
  isPrimary = false;
}

export class UpdateTenantDomainDto {
  @IsBoolean()
  @IsOptional()
  isPrimary?: boolean;

  @IsIn(['ACTIVE', 'DISABLED', 'PENDING'])
  @IsOptional()
  status?: 'ACTIVE' | 'DISABLED' | 'PENDING';

  @IsInt()
  @Min(1)
  version!: number;
}

export class UpdateTenantFeatureDto {
  @IsBoolean()
  enabled!: boolean;

  @IsInt()
  @Min(1)
  version!: number;
}

export class UpdateTenantQuotaDto {
  @IsBoolean()
  enforced!: boolean;

  @IsInt()
  @Min(0)
  @Max(1_000_000_000)
  limit!: number;

  @IsIn(['STATIC', 'DAILY', 'MONTHLY'])
  period!: TenantQuotaPeriod;

  @IsInt()
  @Min(1)
  version!: number;

  @IsInt()
  @Min(1)
  @Max(100)
  warningThresholdPercent!: number;
}

export class TenantFeatureKeyParamDto {
  @IsIn(tenantFeatureKeys)
  key!: TenantFeatureKey;
}

export class TenantQuotaKeyParamDto {
  @IsIn(tenantQuotaKeys)
  key!: TenantQuotaKey;
}
