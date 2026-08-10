import { ApiProperty } from '@nestjs/swagger';
import { IsBoolean, IsString, MaxLength, MinLength } from 'class-validator';

export class AdminSupportMessageDto {
  @ApiProperty({ maxLength: 4000, minLength: 1 })
  @IsString()
  @MaxLength(4000)
  @MinLength(1)
  body!: string;

  @ApiProperty({ default: false })
  @IsBoolean()
  internal!: boolean;
}
