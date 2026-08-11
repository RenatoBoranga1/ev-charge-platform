import { ApiPropertyOptional } from '@nestjs/swagger';
import { ReservationStatus } from '@solis/database';
import { IsEnum, IsOptional } from 'class-validator';

export class ListReservationsDto {
  @ApiPropertyOptional({ enum: ReservationStatus })
  @IsEnum(ReservationStatus)
  @IsOptional()
  status?: ReservationStatus;
}
