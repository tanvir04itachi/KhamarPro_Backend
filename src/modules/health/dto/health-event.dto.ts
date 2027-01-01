import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  HealthEventType,
  HealthRoute,
  MediaStatus,
  OfficeKind,
  QtyUnit,
  SymptomSeverity,
} from '@prisma/client';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsISO8601,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Matches,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';

import { FinanceField } from '../../../common/auth';
import { NegativeStockOverrideDto } from '../../../common/dto/negative-stock.dto';
import { PaginationQuery } from '../../../common/dto/pagination.dto';
import { IsDecimalString } from '../../../common/validation/is-decimal-string';
import { IsLocalDate } from '../../../common/validation/is-local-date';
import { IsOptionalNotNull } from '../../../common/validation/is-optional-not-null';
import { RECORDED_TYPES, type RecordedType } from '../domain/health-event.rules';

const ROUTES = Object.values(HealthRoute);
const UNITS = Object.values(QtyUnit);
const TYPES = Object.values(HealthEventType);
const SEVERITIES = Object.values(SymptomSeverity);
const lower = (id: unknown): unknown => (typeof id === 'string' ? id.toLowerCase() : id);

export class CreateHealthEventDto {
  @ApiPropertyOptional({ format: 'uuid', description: 'Client id: sending the same record again is safe' })
  @IsOptionalNotNull()
  @IsUUID('all')
  readonly id?: string;

  @ApiProperty({
    enum: RECORDED_TYPES,
    description:
      'Other types come with later steps. DISEASE takes no fields of goods, the others no symptoms',
  })
  @IsIn(RECORDED_TYPES)
  readonly type!: RecordedType;

  @ApiProperty({ example: '2026-12-12', description: 'From the day of placement to today' })
  @IsLocalDate()
  readonly eventDate!: string;

  @ApiPropertyOptional({ format: 'uuid', nullable: true, description: 'The task this completes' })
  @IsOptional()
  @IsUUID('all')
  readonly scheduleTaskId?: string | null;

  @ApiPropertyOptional({
    format: 'uuid',
    nullable: true,
    description: 'The item in stock. Without it nothing leaves the stock and there is no cost',
  })
  @IsOptional()
  @IsUUID('all')
  readonly itemId?: string | null;

  @ApiPropertyOptional({
    format: 'uuid',
    nullable: true,
    description: 'The lot it came from; without it the oldest is used first',
  })
  @IsOptional()
  @IsUUID('all')
  readonly lotId?: string | null;

  @ApiPropertyOptional({
    format: 'uuid',
    nullable: true,
    description: 'From GET /catalog/products; taken from the item when that names one',
  })
  @IsOptional()
  @IsUUID('all')
  readonly productId?: string | null;

  @ApiPropertyOptional({
    nullable: true,
    description: 'Required without itemId and productId, unless DISEASE',
  })
  @IsOptional()
  @IsString()
  @Length(1, 100)
  @Matches(/\S/)
  readonly productName?: string | null;

  @ApiPropertyOptional({
    nullable: true,
    example: 'VAX-99',
    description: 'On the label; taken from the lot when left out',
  })
  @IsOptional()
  @IsString()
  @Length(1, 60)
  @Matches(/\S/)
  readonly batchNo?: string | null;

  @ApiPropertyOptional({ nullable: true, example: '2027-06-30', description: 'Like batchNo' })
  @IsOptional()
  @IsLocalDate()
  readonly expiryDate?: string | null;

  @ApiPropertyOptional({ nullable: true, example: '1', description: 'Together with doseUnit' })
  @IsOptional()
  @IsDecimalString({ scale: 3, min: '0', exclusiveMin: true, max: '999999999' })
  readonly dose?: string | null;

  @ApiPropertyOptional({ nullable: true, example: 'g/L' })
  @IsOptional()
  @IsString()
  @Length(1, 30)
  @Matches(/\S/)
  readonly doseUnit?: string | null;

  @ApiPropertyOptional({ enum: HealthRoute, nullable: true })
  @IsOptional()
  @IsIn(ROUTES)
  readonly route?: HealthRoute | null;

  @ApiPropertyOptional({ nullable: true, example: '2', description: 'Used up; required with itemId' })
  @IsOptional()
  @IsDecimalString({ scale: 3, min: '0', exclusiveMin: true, max: '99999999' })
  readonly qty?: string | null;

  @ApiPropertyOptional({ enum: QtyUnit, nullable: true, example: 'VIAL', description: 'Together with qty' })
  @IsOptional()
  @IsIn(UNITS)
  readonly qtyUnit?: QtyUnit | null;

  @ApiPropertyOptional({
    nullable: true,
    example: 3,
    description: 'Days it goes on after eventDate; not for a vaccination',
  })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(365)
  readonly durationDays?: number | null;

  @ApiPropertyOptional({ format: 'uuid', description: 'A member of the team; the sender when left out' })
  @IsOptionalNotNull()
  @IsUUID('all')
  readonly administeredBy?: string;

  @ApiPropertyOptional({ type: [String], description: 'DISEASE: from GET /catalog/symptoms, of the species' })
  @IsOptionalNotNull()
  @IsArray()
  @ArrayMaxSize(30)
  @ArrayUnique(lower)
  @IsUUID('all', { each: true })
  readonly symptomIds?: string[];

  @ApiPropertyOptional({ enum: SymptomSeverity, nullable: true, description: 'DISEASE only' })
  @IsOptional()
  @IsIn(SEVERITIES)
  readonly severity?: SymptomSeverity | null;

  @ApiPropertyOptional({
    type: [String],
    description: 'DISEASE: ids of uploads with the purpose SYMPTOM; the upload may still follow',
  })
  @IsOptionalNotNull()
  @IsArray()
  @ArrayMaxSize(10)
  @ArrayUnique(lower)
  @IsUUID('all', { each: true })
  readonly photoMediaIds?: string[];

  @ApiPropertyOptional({
    description: 'DISEASE: the farmer suspects a notifiable disease. Set by the server for such symptoms',
  })
  @IsOptionalNotNull()
  @IsBoolean()
  readonly notifiableSuspected?: boolean;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsString()
  @Length(0, 1000)
  readonly notes?: string | null;

  @ApiPropertyOptional({ description: 'Only when it is more than the stock (422 INSUFFICIENT_STOCK)' })
  @IsOptionalNotNull()
  @ValidateNested()
  @Type(() => NegativeStockOverrideDto)
  readonly negativeStockOverride?: NegativeStockOverrideDto;

  @ApiPropertyOptional({
    example: '2026-12-24T04:02:11Z',
    description: 'When it was written on the device; decides whether it is late',
  })
  @IsOptionalNotNull()
  @IsISO8601({ strict: true })
  @Matches(/T.*(Z|[+-]\d{2}:\d{2})$/)
  readonly clientCreatedAt?: string;
}

export class CancelHealthEventDto {
  @ApiProperty({ example: 'ভুল ব্যাচে লেখা হয়েছে' })
  @IsString()
  @Length(1, 1000)
  @Matches(/\S/)
  readonly reason!: string;
}

export class ListHealthEventsQuery extends PaginationQuery {
  @ApiPropertyOptional({ enum: HealthEventType })
  @IsOptionalNotNull()
  @IsIn(TYPES)
  readonly type?: HealthEventType;
}

const text = (example: string, description?: string) => ({
  type: String,
  nullable: true,
  example,
  ...(description ? { description } : {}),
});
const uuid = { type: String, format: 'uuid', nullable: true } as const;

export class SymptomPhotoResponse {
  @ApiProperty({ format: 'uuid', description: 'Open it with GET /media/{mediaId}' })
  readonly mediaId!: string;
  @ApiProperty({ enum: MediaStatus, description: 'UPLOADING also before the upload has started' })
  readonly status!: MediaStatus;
}

export class HealthEventResponse {
  @ApiProperty({ format: 'uuid' }) readonly id!: string;
  @ApiProperty({ format: 'uuid' }) readonly batchId!: string;
  @ApiProperty({ enum: HealthEventType }) readonly type!: HealthEventType;
  @ApiProperty({ example: '2026-12-12' }) readonly eventDate!: string;
  @ApiProperty(uuid) readonly productId!: string | null;
  @ApiProperty(uuid) readonly itemId!: string | null;
  @ApiProperty({ ...uuid, description: 'Only when it was chosen' }) readonly lotId!: string | null;
  @ApiProperty(text('Gumboro vaccine', 'Null for a disease')) readonly productName!: string | null;
  @ApiProperty(text('VAX-99')) readonly batchNo!: string | null;
  @ApiProperty(text('2027-06-30')) readonly expiryDate!: string | null;
  @ApiProperty(text('1.000')) readonly dose!: string | null;
  @ApiProperty(text('g/L')) readonly doseUnit!: string | null;
  @ApiProperty({ enum: HealthRoute, nullable: true }) readonly route!: HealthRoute | null;
  @ApiProperty(text('2.000')) readonly qty!: string | null;
  @ApiProperty({ enum: QtyUnit, nullable: true }) readonly qtyUnit!: QtyUnit | null;
  @ApiProperty({ type: Number, nullable: true }) readonly durationDays!: number | null;
  @ApiProperty({ type: Number, nullable: true, example: 7, description: 'Null: not known, never zero' })
  readonly withdrawalDays!: number | null;
  @ApiProperty(text('2026-12-22', 'The last day on which nothing may be sold (FR-HLT-07)'))
  readonly withdrawalUntil!: string | null;
  @ApiProperty({
    type: Boolean,
    nullable: true,
    description: 'Approved by an expert (FR-HLT-18); null when no withdrawal applies',
  })
  readonly withdrawalVerified!: boolean | null;
  @ApiProperty({ format: 'uuid' }) readonly administeredBy!: string;
  @ApiProperty({ type: String, nullable: true }) readonly negativeStockReason!: string | null;
  @ApiProperty({ type: [String], format: 'uuid' }) readonly symptomIds!: readonly string[];
  @ApiProperty({ enum: SymptomSeverity, nullable: true }) readonly severity!: SymptomSeverity | null;
  @ApiProperty({ type: [SymptomPhotoResponse] }) readonly photos!: readonly SymptomPhotoResponse[];
  @ApiProperty({ description: 'May be a disease that has to be reported; not a diagnosis (FR-HLT-17)' })
  readonly notifiableSuspected!: boolean;
  @ApiProperty({ type: String, nullable: true }) readonly notes!: string | null;
  @ApiProperty({ type: String, nullable: true }) readonly cancelledAt!: string | null;
  @ApiProperty(uuid) readonly cancelledBy!: string | null;
  @ApiProperty({ type: String, nullable: true }) readonly cancelReason!: string | null;
  @ApiProperty({ example: 1 }) readonly version!: number;
  @ApiProperty({ format: 'uuid' }) readonly createdBy!: string;
  @ApiProperty() readonly createdAt!: string;
}

export class NotifiableOfficeResponse {
  @ApiProperty({ enum: OfficeKind }) readonly kind!: OfficeKind;
  @ApiProperty({ example: 'গাজীপুর', description: 'Of the farm' }) readonly district!: string;
  @ApiProperty({ example: 'শ্রীপুর' }) readonly upazila!: string;
  @ApiProperty({ type: String, nullable: true, description: 'Null: not entered yet' })
  readonly phone!: string | null;
  @ApiProperty({ type: String, nullable: true }) readonly address!: string | null;
}

export class NotifiableResponse {
  @ApiProperty({ type: NotifiableOfficeResponse }) readonly office!: NotifiableOfficeResponse;
  @ApiProperty({
    example: '/health-events/01942f6e-…/incident.html',
    description: 'Below /api/v1. A page to print, or a PDF when the server makes them',
  })
  readonly incidentPdfUrl!: string;
}

export class HealthEventDetailResponse extends HealthEventResponse {
  @ApiProperty(uuid) readonly scheduleTaskId!: string | null;
  @ApiProperty({ type: String, nullable: true }) readonly administeredByName!: string | null;
  @ApiProperty({ description: 'Past its expiry date on the day it was given' }) readonly expired!: boolean;
  @ApiProperty({ description: 'Some of it was not in stock and no purchase has covered it yet' })
  readonly negativeStock!: boolean;
  @ApiProperty({
    type: NotifiableResponse,
    nullable: true,
    description: 'Whom to contact when notifiableSuspected; null otherwise and for a cancelled record',
  })
  readonly notifiable!: NotifiableResponse | null;

  @FinanceField()
  @ApiProperty({
    ...text('450.00', 'Only with finance.view; null when it did not come out of the stock'),
    required: false,
  })
  readonly cost!: string | null;
}
