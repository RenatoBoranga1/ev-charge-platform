import { ApiProperty } from '@nestjs/swagger';
import { IsString, MaxLength, MinLength } from 'class-validator';

export class SupportMessageDto {
  @ApiProperty({ maxLength: 4000, minLength: 1 })
  @IsString()
  @MaxLength(4000)
  @MinLength(1)
  body!: string;
}
