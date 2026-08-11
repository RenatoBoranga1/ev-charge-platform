import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { SupportTicketCategory, SupportTicketPriority } from '@solis/database';
import {
  IsEnum,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  MinLength,
} from 'class-validator';

export class CreateSupportTicketDto {
  @ApiProperty({ minLength: 4, maxLength: 4000 })
  @IsString()
  @MaxLength(4000)
  @MinLength(4)
  message!: string;

  @ApiProperty({ enum: SupportTicketCategory })
  @IsEnum(SupportTicketCategory)
  category!: SupportTicketCategory;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  chargingSessionId?: string;

  @ApiPropertyOptional({ enum: SupportTicketPriority })
  @IsEnum(SupportTicketPriority)
  @IsOptional()
  priority?: SupportTicketPriority;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  stationId?: string;

  @ApiProperty({ maxLength: 160, minLength: 4 })
  @IsString()
  @MaxLength(160)
  @MinLength(4)
  subject!: string;
}
