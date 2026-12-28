import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString, IsUUID, Length } from 'class-validator';

import { IsBdMobile } from '../../../common/validation/is-bd-mobile';

export class RedeemRecoveryDto {
  @ApiProperty({ example: '+8801712345678' })
  @IsBdMobile()
  readonly mobile!: string;

  @ApiProperty({ example: 'K7QM-3XPA', description: '8 characters; case, spaces and dashes are ignored' })
  @IsString()
  @Length(8, 12)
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
