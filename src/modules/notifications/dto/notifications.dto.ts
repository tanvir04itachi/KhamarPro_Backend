import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { AlertSeverity, AlertType } from '@prisma/client';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  Equals,
  IsArray,
  IsBoolean,
  IsIn,
  IsUUID,
  Matches,
  ValidateNested,
} from 'class-validator';

import { PaginationQuery } from '../../../common/dto/pagination.dto';
import { IsOptionalNotNull } from '../../../common/validation/is-optional-not-null';

const REASONS = ['RAISED', 'ESCALATED'] as const;

export class ListNotificationsQuery extends PaginationQuery {
  @ApiPropertyOptional({ enum: ['true', 'false'], description: 'true: only what has not been read' })
  @IsOptionalNotNull()
  @IsIn(['true', 'false'])
  readonly unread?: 'true' | 'false';
}

export class NotificationResponse {
  @ApiProperty({ format: 'uuid' }) readonly id!: string;
  @ApiProperty({ format: 'uuid' }) readonly alertId!: string;
  @ApiProperty({ format: 'uuid' }) readonly farmId!: string;
  @ApiProperty({ type: String, format: 'uuid', nullable: true }) readonly batchId!: string | null;
  @ApiProperty({ enum: AlertType }) readonly type!: AlertType;
  @ApiProperty({ enum: AlertSeverity }) readonly severity!: AlertSeverity;
  @ApiProperty({ enum: REASONS, description: 'ESCALATED: nobody had reacted to a critical alert' })
  readonly reason!: (typeof REASONS)[number];
  @ApiProperty({ example: 'মৃত্যুহার বৃদ্ধি' }) readonly title!: string;
  @ApiProperty({ example: 'শেড ১: আজ ১২টি মারা গেছে (১.২০%)। ডাক্তার ডাকুন।' }) readonly body!: string;
  @ApiProperty() readonly createdAt!: string;
  @ApiProperty({ type: String, nullable: true }) readonly readAt!: string | null;
}

/** Either `ids` or `all`. */
export class MarkReadDto {
  @ApiPropertyOptional({ type: [String], format: 'uuid', maxItems: 200 })
  @IsOptionalNotNull()
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(200)
  @IsUUID('all', { each: true })
  readonly ids?: string[];

  @ApiPropertyOptional({ enum: [true] })
  @IsOptionalNotNull()
  @Equals(true)
  readonly all?: true;
}

export class UnreadResponse {
  @ApiProperty({ example: 0 }) readonly unread!: number;
}

export class TypePreferenceDto {
  @ApiProperty({ enum: AlertType })
  @IsIn(Object.values(AlertType))
  readonly type!: AlertType;

  @ApiProperty()
  @IsBoolean()
  readonly push!: boolean;

  @ApiProperty()
  @IsBoolean()
  readonly sms!: boolean;
}

export class SetPreferencesDto {
  @ApiProperty({ description: 'Off: no push messages of this tenant at all' })
  @IsBoolean()
  readonly push!: boolean;

  @ApiProperty({ description: 'Off: no SMS of this tenant at all' })
  @IsBoolean()
  readonly sms!: boolean;

  @ApiPropertyOptional({ type: [TypePreferenceDto], description: 'A type that is left out gets everything' })
  @IsOptionalNotNull()
  @IsArray()
  @ArrayMaxSize(Object.values(AlertType).length)
  @ArrayUnique((t: TypePreferenceDto) => t?.type)
  @ValidateNested({ each: true })
  @Type(() => TypePreferenceDto)
  readonly types?: TypePreferenceDto[];
}

export class QuietHoursResponse {
  @ApiProperty({ example: '22:00' }) readonly start!: string;
  @ApiProperty({ example: '06:00' }) readonly end!: string;
}

export class PreferencesResponse {
  @ApiProperty() readonly push!: boolean;
  @ApiProperty() readonly sms!: boolean;
  @ApiProperty({ description: 'false: this server sends no alerts by SMS; show the switch as disabled' })
  readonly smsEnabled!: boolean;
  @ApiProperty({ type: QuietHoursResponse, nullable: true, description: 'Changed with PATCH /me' })
  readonly quietHours!: QuietHoursResponse | null;
  @ApiProperty({ type: [TypePreferenceDto], description: 'The types the member may see' })
  readonly types!: readonly TypePreferenceDto[];
}

export class SmsUsageQuery {
  @ApiPropertyOptional({ example: '2026-12', description: 'This month without it' })
  @IsOptionalNotNull()
  @Matches(/^20\d{2}-(0[1-9]|1[0-2])$/)
  readonly month?: string;
}

export class SmsCountsResponse {
  @ApiProperty() readonly sent!: number;
  @ApiProperty({ description: 'Waiting for its time or for another try' }) readonly queued!: number;
  @ApiProperty() readonly failed!: number;
  @ApiProperty({ description: 'Not needed any more, not wanted, or over the quota' })
  readonly skipped!: number;
}

export class SmsUsageResponse {
  @ApiProperty({ example: '2026-12' }) readonly month!: string;
  @ApiProperty({ description: 'false: this server sends no alerts by SMS' }) readonly enabled!: boolean;
  @ApiProperty({ description: 'Parts: a long message counts as several' }) readonly segmentsSent!: number;
  @ApiProperty({ type: Number, nullable: true, description: 'null: no limit' }) readonly quota!:
    number | null;
  @ApiProperty({ type: SmsCountsResponse }) readonly messages!: SmsCountsResponse;
}
