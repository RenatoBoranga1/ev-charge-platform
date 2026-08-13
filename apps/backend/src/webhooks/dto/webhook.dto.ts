import {
  ArrayNotEmpty,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUrl,
  Length,
  Min,
} from 'class-validator';
import {
  publicWebhookEventTypes,
  type PublicWebhookEventType,
} from '@solis/admin-contracts';

export class CreateWebhookEndpointDto {
  @ArrayNotEmpty()
  @IsArray()
  @IsIn(publicWebhookEventTypes, { each: true })
  eventTypes!: PublicWebhookEventType[];

  @IsString()
  @Length(2, 120)
  name!: string;

  @IsUrl({ protocols: ['http', 'https'], require_protocol: true })
  @Length(1, 2048)
  url!: string;
}

export class UpdateWebhookEndpointDto {
  @IsOptional()
  @ArrayNotEmpty()
  @IsArray()
  @IsIn(publicWebhookEventTypes, { each: true })
  eventTypes?: PublicWebhookEventType[];

  @IsOptional()
  @IsString()
  @Length(2, 120)
  name?: string;

  @IsOptional()
  @IsUrl({ protocols: ['http', 'https'], require_protocol: true })
  @Length(1, 2048)
  url?: string;

  @IsInt()
  @Min(1)
  version!: number;
}

export class SetWebhookEnabledDto {
  @IsBoolean()
  enabled!: boolean;

  @IsInt()
  @Min(1)
  version!: number;
}

export class RotateWebhookSecretDto {
  @IsInt()
  @Min(1)
  version!: number;
}

export class RevokeWebhookEndpointDto extends RotateWebhookSecretDto {
  @IsString()
  @Length(5, 500)
  reason!: string;
}

export class WebhookDeliveryQueryDto {
  @IsIn(['PENDING', 'PROCESSING', 'DELIVERED', 'FAILED', 'DEAD_LETTER'])
  @IsOptional()
  status?: 'PENDING' | 'PROCESSING' | 'DELIVERED' | 'FAILED' | 'DEAD_LETTER';
}
