import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString, IsUUID, Length } from 'class-validator';

export class RefreshDto {
  @ApiPropertyOptional({ example: 'rt_…', description: 'Mobile; the web sends the HttpOnly cookie instead' })
  @IsOptional()
  @IsString()
  @Length(10, 200)
  readonly refreshToken?: string;

  @ApiProperty({ format: 'uuid', description: 'The device the token was issued to' })
  @IsUUID()
  readonly deviceId!: string;
}
