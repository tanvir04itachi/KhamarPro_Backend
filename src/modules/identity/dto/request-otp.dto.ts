import { ApiProperty } from '@nestjs/swagger';
import { OtpPurpose } from '@prisma/client';
import { IsEnum } from 'class-validator';

import { IsBdMobile } from '../../../common/validation/is-bd-mobile';

export class RequestOtpDto {
  @ApiProperty({ example: '+8801712345678', description: 'Bangladesh mobile; 01XXXXXXXXX is accepted too' })
  @IsBdMobile()
  readonly mobile!: string;

  @ApiProperty({ enum: OtpPurpose, example: 'LOGIN' })
  @IsEnum(OtpPurpose)
  readonly purpose!: OtpPurpose;
}

export class OtpIssuedResponse {
  @ApiProperty({ format: 'uuid' }) readonly otpRequestId!: string;
  @ApiProperty({ example: 300 }) readonly expiresInSec!: number;
  @ApiProperty({ example: 60 }) readonly resendAfterSec!: number;
  @ApiProperty({ enum: ['SMS'], example: 'SMS' }) readonly channel!: 'SMS';
}
