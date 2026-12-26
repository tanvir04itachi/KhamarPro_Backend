import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString, IsUUID, Length, Matches } from 'class-validator';

export class VerifyOtpDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  readonly otpRequestId!: string;

  @ApiProperty({ example: '482913', description: '6 digits' })
  @Matches(/^\d{6}$/)
  readonly code!: string;

  @ApiProperty({ format: 'uuid', description: 'Generated once per install (X-Device-Id)' })
  @IsUUID()
  readonly deviceId!: string;

  @ApiPropertyOptional({ example: 'Symphony Z60' })
  @IsOptional()
  @IsString()
  @Length(1, 100)
  readonly deviceName?: string;
}
