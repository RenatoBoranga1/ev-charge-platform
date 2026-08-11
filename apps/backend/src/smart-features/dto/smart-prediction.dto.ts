import { Type } from 'class-transformer';
import { IsInt, IsOptional, IsUUID, Max, Min } from 'class-validator';

export class CreateSmartPredictionDto {
  @IsUUID()
  connectorId!: string;

  @IsUUID()
  vehicleId!: string;

  @IsOptional()
  @IsUUID()
  chargingSessionId?: string;

  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(99)
  initialSoc!: number;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  targetSoc!: number;
}
