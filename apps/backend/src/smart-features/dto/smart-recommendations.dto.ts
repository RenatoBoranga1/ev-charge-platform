import { Type } from 'class-transformer';
import { IsIn, IsNumber, IsOptional, IsUUID, Max, Min } from 'class-validator';

import { NearbyStationsDto } from '../../stations/dto/nearby-stations.dto';

export class SmartRecommendationsQueryDto extends NearbyStationsDto {
  @IsOptional()
  @IsUUID()
  vehicleId?: string;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(1)
  @Max(20)
  limit = 5;
}

export class RecommendationFeedbackDto {
  @IsIn(['SELECTED', 'IGNORED', 'DISMISSED'])
  feedbackType!: 'DISMISSED' | 'IGNORED' | 'SELECTED';

  @IsOptional()
  @IsUUID()
  stationId?: string;
}
