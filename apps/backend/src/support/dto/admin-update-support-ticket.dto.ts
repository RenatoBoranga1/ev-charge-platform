import { ApiPropertyOptional } from '@nestjs/swagger';
import { SupportTicketPriority, SupportTicketStatus } from '@solis/database';
import { IsEnum, IsInt, IsOptional, IsUUID, Min } from 'class-validator';

export class AdminUpdateSupportTicketDto {
  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  assignedToUserId?: string;

  @ApiPropertyOptional({ enum: SupportTicketPriority })
  @IsEnum(SupportTicketPriority)
  @IsOptional()
  priority?: SupportTicketPriority;

  @ApiPropertyOptional({ enum: SupportTicketStatus })
  @IsEnum(SupportTicketStatus)
  @IsOptional()
  status?: SupportTicketStatus;

  @ApiPropertyOptional({ minimum: 1 })
  @IsInt()
  @Min(1)
  version!: number;
}
