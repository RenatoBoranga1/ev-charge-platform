import { Type } from 'class-transformer';
import {
  ArrayNotEmpty,
  IsArray,
  IsBoolean,
  IsDateString,
  IsIn,
  IsInt,
  Max,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Min,
} from 'class-validator';
import { m2mScopes, type M2MScope } from '@solis/admin-contracts';

export class M2MTokenDto {
  @IsString()
  @Length(45, 96)
  client_id!: string;

  @IsString()
  @Length(56, 160)
  client_secret!: string;

  @IsIn(['client_credentials'])
  grant_type!: 'client_credentials';

  @IsOptional()
  @IsString()
  @Length(1, 500)
  scope?: string;
}

export class CreateServiceAccountDto {
  @IsOptional()
  @IsString()
  @Length(1, 500)
  description?: string | null;

  @IsString()
  @Length(2, 120)
  name!: string;

  @ArrayNotEmpty()
  @IsArray()
  @IsIn(m2mScopes, { each: true })
  scopes!: M2MScope[];
}

export class UpdateServiceAccountDto {
  @IsOptional()
  @IsString()
  @Length(1, 500)
  description?: string | null;

  @IsOptional()
  @IsString()
  @Length(2, 120)
  name?: string;

  @IsOptional()
  @IsArray()
  @IsIn(m2mScopes, { each: true })
  scopes?: M2MScope[];

  @IsInt()
  @Min(1)
  version!: number;
}

export class SetServiceAccountEnabledDto {
  @IsBoolean()
  enabled!: boolean;

  @IsInt()
  @Min(1)
  version!: number;
}

export class RevokeServiceAccountDto {
  @IsString()
  @Length(5, 500)
  reason!: string;

  @IsInt()
  @Min(1)
  version!: number;
}

export class CreateCredentialDto {
  @IsDateString()
  @IsOptional()
  expiresAt?: string | null;

  @IsOptional()
  @IsUUID()
  rotationParentId?: string;

  @IsBoolean()
  @IsOptional()
  revokePrevious?: boolean;
}

export class M2MStationQueryDto {
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(200)
  @IsOptional()
  limit = 50;
}
