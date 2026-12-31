import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { AlertResolution, AlertSeverity, AlertStatus, AlertType } from '@prisma/client';
import { IsBoolean, IsIn, IsISO8601, IsString, IsUUID, Length, Matches } from 'class-validator';

import { PaginationQuery } from '../../../common/dto/pagination.dto';
import { IsOptionalNotNull } from '../../../common/validation/is-optional-not-null';

const INSTANT = /T.*(Z|[+-]\d{2}:\d{2})$/;

export class ListAlertsQuery extends PaginationQuery {
  @ApiPropertyOptional({ enum: AlertStatus, description: 'Without it: everything that is not resolved' })
  @IsOptionalNotNull()
  @IsIn(Object.values(AlertStatus))
  readonly status?: AlertStatus;

  @ApiPropertyOptional({ enum: AlertSeverity })
  @IsOptionalNotNull()
  @IsIn(Object.values(AlertSeverity))
  readonly severity?: AlertSeverity;

  @ApiPropertyOptional({ enum: AlertType })
  @IsOptionalNotNull()
  @IsIn(Object.values(AlertType))
  readonly type?: AlertType;

  @ApiPropertyOptional({ format: 'uuid', description: 'All farms of the member without it' })
  @IsOptionalNotNull()
  @IsUUID('all')
  readonly farmId?: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptionalNotNull()
  @IsUUID('all')
  readonly batchId?: string;
}

export class AcknowledgeAlertDto {
  @ApiPropertyOptional({ example: '2026-12-24T04:02:11Z', description: 'When it was done on the device' })
  @IsOptionalNotNull()
  @IsISO8601({ strict: true })
  @Matches(INSTANT)
  readonly clientCreatedAt?: string;
}

export class SnoozeAlertDto extends AcknowledgeAlertDto {
  @ApiProperty({ example: '2026-12-24T10:00:00Z', description: 'At most 7 days ahead' })
  @IsISO8601({ strict: true })
  @Matches(INSTANT)
  readonly until!: string;
}

export class ResolveAlertDto extends AcknowledgeAlertDto {
  @ApiPropertyOptional({ example: 'ফ্যান ঠিক করা হয়েছে' })
  @IsOptionalNotNull()
  @IsString()
  @Length(1, 1000)
  @Matches(/\S/)
  readonly note?: string;
}

export class TickChecklistDto extends AcknowledgeAlertDto {
  @ApiProperty({ example: 'CALL_VET' })
  @IsString()
  @Length(1, 100)
  readonly itemKey!: string;

  @ApiProperty()
  @IsBoolean()
  readonly done!: boolean;
}

const text = (example?: string, description?: string) => ({
  type: String,
  nullable: true,
  ...(example ? { example } : {}),
  ...(description ? { description } : {}),
});
const params = (description: string, example: object) =>
  ({ type: 'object', additionalProperties: true, description, example }) as const;

export class AdviceResponse {
  @ApiProperty({ example: 'CALL_VET' }) readonly key!: string;
  @ApiProperty() readonly textBn!: string;
  @ApiProperty() readonly textEn!: string;
}

export class ChecklistItemResponse extends AdviceResponse {
  @ApiProperty() readonly done!: boolean;
  @ApiProperty(text()) readonly doneBy!: string | null;
  @ApiProperty(text()) readonly doneAt!: string | null;
}

export class AlertThresholdUsedResponse {
  @ApiProperty({ example: 'FARM', description: 'PLATFORM, TEMPLATE, TENANT, FARM or BATCH' })
  readonly level!: string;
  @ApiProperty(params('', { dailyPctAbove: '0.5' })) readonly params!: Readonly<Record<string, unknown>>;
}

export class AlertResponse {
  @ApiProperty({ format: 'uuid' }) readonly id!: string;
  @ApiProperty({ format: 'uuid' }) readonly farmId!: string;
  @ApiProperty({ ...text(undefined, 'null: about the farm as a whole'), format: 'uuid' })
  readonly batchId!: string | null;
  @ApiProperty({ enum: AlertType }) readonly type!: AlertType;
  @ApiProperty({ enum: AlertSeverity }) readonly severity!: AlertSeverity;
  @ApiProperty({ enum: AlertStatus, description: 'A SNOOZED alert is open again from `snoozedUntil`' })
  readonly status!: AlertStatus;
  @ApiProperty(params('The figures and record ids behind it, by type (APIEndpoint §18)', { pct: '1.26' }))
  readonly params!: Readonly<Record<string, unknown>>;
  @ApiProperty({ type: AlertThresholdUsedResponse }) readonly threshold!: AlertThresholdUsedResponse;
  @ApiProperty({ type: [ChecklistItemResponse] }) readonly checklist!: readonly ChecklistItemResponse[];
  @ApiProperty({ type: [AdviceResponse] }) readonly suggestions!: readonly AdviceResponse[];
  @ApiProperty({ description: 'Show the advice disclaimer (BR-07)' }) readonly advisory!: boolean;
  @ApiProperty() readonly firstSeenAt!: string;
  @ApiProperty(text()) readonly acknowledgedBy!: string | null;
  @ApiProperty(text()) readonly acknowledgedAt!: string | null;
  @ApiProperty(text()) readonly snoozedBy!: string | null;
  @ApiProperty(text()) readonly snoozedUntil!: string | null;
  @ApiProperty(text(undefined, 'When owners and managers were told that nobody had reacted'))
  readonly escalatedAt!: string | null;
  @ApiProperty({ enum: AlertResolution, nullable: true }) readonly resolution!: AlertResolution | null;
  @ApiProperty(text()) readonly resolvedBy!: string | null;
  @ApiProperty(text()) readonly resolvedAt!: string | null;
  @ApiProperty(text()) readonly resolutionNote!: string | null;
  @ApiProperty({ example: 1 }) readonly version!: number;
}

/** With where it is, for the inbox. */
export class AlertDetailResponse extends AlertResponse {
  @ApiProperty({ example: 'মদিনা পোল্ট্রি' }) readonly farmName!: string;
  @ApiProperty({ ...text(), format: 'uuid' }) readonly unitId!: string | null;
  @ApiProperty(text('BR-2612-01')) readonly batchCode!: string | null;
  @ApiProperty(text()) readonly batchName!: string | null;
}
