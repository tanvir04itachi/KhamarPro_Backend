import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Role, TenantType } from '@prisma/client';
import { Type } from 'class-transformer';
import { IsBoolean, IsIn, IsOptional, IsString, Length, Matches, ValidateNested } from 'class-validator';

const HH_MM = /^([01]\d|2[0-3]):[0-5]\d$/;

export class QuietHoursDto {
  @ApiProperty({ example: '22:00', description: 'Asia/Dhaka local time, HH:mm' })
  @Matches(HH_MM)
  readonly start!: string;

  @ApiProperty({ example: '06:00' })
  @Matches(HH_MM)
  readonly end!: string;
}

export class UpdateMeDto {
  @ApiPropertyOptional({ example: 'রহিম উদ্দিন' })
  @IsOptional()
  @IsString()
  @Length(1, 100)
  readonly name?: string;

  @ApiPropertyOptional({ enum: ['bn', 'en'] })
  @IsOptional()
  @IsIn(['bn', 'en'])
  readonly language?: 'bn' | 'en';

  @ApiPropertyOptional({ enum: ['BN', 'LATN'] })
  @IsOptional()
  @IsIn(['BN', 'LATN'])
  readonly numerals?: 'BN' | 'LATN';

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  readonly highContrast?: boolean;

  @ApiPropertyOptional({ type: QuietHoursDto, nullable: true, description: 'null turns quiet hours off' })
  @IsOptional()
  @ValidateNested()
  @Type(() => QuietHoursDto)
  readonly quietHours?: QuietHoursDto | null;
}

export class PushTokenDto {
  @ApiProperty({ description: 'The Firebase token of this install' })
  @IsString()
  @Length(1, 4096)
  @Matches(/^\S+$/)
  readonly token!: string;

  @ApiProperty({ enum: ['ANDROID', 'WEB'] })
  @IsIn(['ANDROID', 'WEB'])
  readonly platform!: 'ANDROID' | 'WEB';
}

export class MeResponse {
  @ApiProperty({ format: 'uuid' }) readonly id!: string;
  @ApiProperty({ example: '+8801712345678' }) readonly mobile!: string;
  @ApiProperty({ nullable: true }) readonly name!: string | null;
  @ApiProperty({ enum: ['bn', 'en'] }) readonly language!: string;
  @ApiProperty({ enum: ['BN', 'LATN'] }) readonly numerals!: 'BN' | 'LATN';
  @ApiProperty() readonly highContrast!: boolean;
  @ApiProperty({ type: QuietHoursDto, nullable: true }) readonly quietHours!: QuietHoursDto | null;
}

export class FarmScopeResponse {
  @ApiProperty({ format: 'uuid' }) readonly farmId!: string;
  @ApiProperty({ type: [String], nullable: true, description: 'null = the whole farm' })
  readonly unitIds!: readonly string[] | null;
}

export class MyTenantResponse {
  @ApiProperty({ format: 'uuid' }) readonly id!: string;
  @ApiProperty({ enum: TenantType }) readonly type!: TenantType;
  @ApiProperty() readonly name!: string;
  @ApiProperty({ example: 'ACTIVE' }) readonly status!: string;
  @ApiProperty({ enum: Role }) readonly role!: Role;
  @ApiProperty({ enum: ['MEMBER', 'GRANT'], description: 'GRANT = time-limited consultant access' })
  readonly access!: 'MEMBER' | 'GRANT';
  @ApiProperty() readonly canViewFinance!: boolean;
  @ApiProperty({ type: [FarmScopeResponse], nullable: true, description: 'null = every farm' })
  readonly farms!: readonly FarmScopeResponse[] | null;
  @ApiProperty({ nullable: true, description: 'Grants only' }) readonly expiresAt!: string | null;
}

export class PermissionsResponse {
  @ApiProperty({ format: 'uuid' }) readonly tenantId!: string;
  @ApiProperty({ enum: Role }) readonly role!: Role;
  @ApiProperty({ type: [String], example: ['farm.view', 'batch.view'] })
  readonly capabilities!: readonly string[];
  @ApiProperty({ type: [FarmScopeResponse], nullable: true }) readonly farms!:
    readonly FarmScopeResponse[] | null;
}

export class DeviceResponse {
  @ApiProperty({ format: 'uuid' }) readonly id!: string;
  @ApiProperty({ nullable: true }) readonly name!: string | null;
  @ApiProperty({ nullable: true, enum: ['ANDROID', 'WEB'] }) readonly platform!: string | null;
  @ApiProperty({ nullable: true }) readonly appVersion!: string | null;
  @ApiProperty() readonly lastSeenAt!: string;
  @ApiProperty({ nullable: true }) readonly revokedAt!: string | null;
  @ApiProperty({ description: 'The device this request comes from' }) readonly current!: boolean;
}
