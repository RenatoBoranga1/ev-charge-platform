import { ApiProperty } from '@nestjs/swagger';
import { IsBoolean, IsInt, IsOptional, Min } from 'class-validator';

export class UpdateNotificationPreferenceDto {
  @ApiProperty()
  @IsBoolean()
  emailEnabled!: boolean;

  @ApiProperty()
  @IsBoolean()
  inAppEnabled!: boolean;

  @ApiProperty()
  @IsBoolean()
  pushEnabled!: boolean;

  @ApiProperty({ minimum: 1, required: false })
  @IsInt()
  @IsOptional()
  @Min(1)
  version?: number;
}
