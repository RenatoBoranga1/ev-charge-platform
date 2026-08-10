import { Transform, Type } from 'class-transformer';
import { IsIn, IsInt, IsObject, IsOptional, IsString, IsUUID, Max, Min } from 'class-validator';
import { ReportExportJobStatus } from '@solis/database';

export class CreateReportExportDto {
  @IsIn(['CSV'])
  format = 'CSV' as const;

  @IsObject()
  @IsOptional()
  filters: Record<string, unknown> = {};

  @IsIn(['CHARGING_SESSIONS'])
  reportType = 'CHARGING_SESSIONS' as const;
}

export class ReportExportListQueryDto {
  @IsOptional()
  @IsUUID()
  cursor?: string;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit = 25;

  @IsOptional()
  @IsIn(Object.values(ReportExportJobStatus))
  status?: ReportExportJobStatus;
}

export class ChargingSessionReportFilters {
  @IsOptional()
  @IsString()
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value))
  from?: string;

  @IsOptional()
  @IsString()
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value))
  status?: string;

  @IsOptional()
  @IsString()
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value))
  to?: string;
}
