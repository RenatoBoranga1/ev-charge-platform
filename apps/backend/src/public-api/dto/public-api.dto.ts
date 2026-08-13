import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsString, IsUUID, Length, Max, Min } from 'class-validator';
import { ConnectorStatus, PaymentIntentStatus, StationStatus } from '@solis/database';

export class PublicListQueryDto {
  @IsOptional()
  @IsUUID()
  cursor?: string;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  @IsOptional()
  limit = 25;

  @IsIn(['asc', 'desc'])
  @IsOptional()
  sort: 'asc' | 'desc' = 'desc';
}

export class PublicStationQueryDto extends PublicListQueryDto {
  @IsOptional()
  @IsString()
  @Length(1, 120)
  city?: string;

  @IsIn(Object.values(StationStatus))
  @IsOptional()
  status?: StationStatus;
}

export class PublicConnectorQueryDto extends PublicListQueryDto {
  @IsIn(Object.values(ConnectorStatus))
  @IsOptional()
  status?: ConnectorStatus;
}

export class PublicSessionQueryDto extends PublicListQueryDto {
  @IsOptional()
  @IsUUID()
  stationId?: string;
}

export class PublicPaymentQueryDto extends PublicListQueryDto {
  @IsIn(Object.values(PaymentIntentStatus))
  @IsOptional()
  status?: PaymentIntentStatus;
}

export class PublicRemoteCommandDto {
  @IsUUID()
  chargingSessionId!: string;

  @IsString()
  @Length(8, 500)
  reason!: string;

  @IsIn(['REMOTE_START', 'REMOTE_STOP'])
  type!: 'REMOTE_START' | 'REMOTE_STOP';
}
