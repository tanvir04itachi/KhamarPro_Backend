import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { EntrySource } from '@prisma/client';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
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

import { PaginationQuery } from '../../../common/dto/pagination.dto';
import { IsDecimalString } from '../../../common/validation/is-decimal-string';
import { IsLocalDate } from '../../../common/validation/is-local-date';
import { IsOptionalNotNull } from '../../../common/validation/is-optional-not-null';

const MAX_COUNT = 10_000_000;
const FEED_UNITS = ['KG', 'G', 'BAG', 'SCOOP'] as const;
/** Members send from these; agents, dealers, SMS and imports come with their own steps. */
const MEMBER_SOURCES = [EntrySource.OWNER_APP, EntrySource.WORKER_APP, EntrySource.WEB] as const;

export class FeedLineDto {
  @ApiPropertyOptional({
    format: 'uuid',
    nullable: true,
    description: 'A feed in stock (GET /inventory/items?category=FEED): it is taken out of the stock',
  })
  @IsOptional()
  @IsUUID('all')
  readonly itemId?: string | null;

  @ApiPropertyOptional({ nullable: true, example: 'স্টার্টার', description: 'Default: name of the item' })
  @IsOptional()
  @IsString()
  @Length(1, 100)
  readonly feedName?: string | null;

  @ApiProperty({ example: '2.5' })
  @IsDecimalString({ scale: 3, min: '0', exclusiveMin: true, max: '999999.999' })
  readonly qty!: string;

  @ApiProperty({ enum: FEED_UNITS, example: 'BAG' })
  @IsIn(FEED_UNITS)
  readonly qtyUnit!: (typeof FEED_UNITS)[number];

  @ApiPropertyOptional({
    nullable: true,
    example: '25',
    description: 'Weight of one BAG or SCOOP; required there, unless the item has a pack size (BAG)',
  })
  @IsOptional()
  @IsDecimalString({ scale: 3, min: '0', exclusiveMin: true, max: '1000' })
  readonly kgPerUnit?: string | null;
}

/** BR-03: the user says that more was used than is in stock, and why. */
export class NegativeStockOverrideDto {
  @ApiProperty({ example: 'কেনার হিসাব এখনো লেখা হয়নি' })
  @IsString()
  @Length(1, 1000)
  @Matches(/\S/)
  readonly reason!: string;
}

export class CauseCountDto {
  @ApiProperty({ format: 'uuid', description: 'From GET /catalog/mortality-causes' })
  @IsUUID()
  readonly causeId!: string;

  @ApiProperty({ example: 3 })
  @IsInt()
  @Min(1)
  @Max(MAX_COUNT)
  readonly count!: number;
}

export class CauseWithPhotosDto extends CauseCountDto {
  @ApiPropertyOptional({
    type: [String],
    description: 'Ids of uploads with the purpose MORTALITY; the upload may still follow',
  })
  @IsOptionalNotNull()
  @IsArray()
  @ArrayMaxSize(10)
  @ArrayUnique((id: unknown) => (typeof id === 'string' ? id.toLowerCase() : id))
  @IsUUID('all', { each: true })
  readonly photoMediaIds?: string[];
}

/** What is entered for a day. In a PATCH, a field left out stays and null clears an optional one. */
export class EntryFieldsDto {
  @ApiPropertyOptional({ default: 0, example: 3 })
  @IsOptionalNotNull()
  @IsInt()
  @Min(0)
  @Max(MAX_COUNT)
  readonly mortality?: number;

  @ApiPropertyOptional({ default: 0 })
  @IsOptionalNotNull()
  @IsInt()
  @Min(0)
  @Max(MAX_COUNT)
  readonly culls?: number;

  @ApiPropertyOptional({ type: [FeedLineDto] })
  @IsOptionalNotNull()
  @IsArray()
  @ArrayMaxSize(20)
  @ValidateNested({ each: true })
  @Type(() => FeedLineDto)
  readonly feed?: FeedLineDto[];

  @ApiPropertyOptional({ nullable: true, example: '180' })
  @IsOptional()
  @IsDecimalString({ scale: 3, min: '0', max: '999999999' })
  readonly waterL?: string | null;

  @ApiPropertyOptional({ nullable: true, example: '33.0' })
  @IsOptional()
  @IsDecimalString({ scale: 2, min: '-10', max: '60' })
  readonly tempC?: string | null;

  @ApiPropertyOptional({ nullable: true, example: '78' })
  @IsOptional()
  @IsDecimalString({ scale: 2, min: '0', max: '100' })
  readonly humidityPct?: string | null;

  @ApiPropertyOptional({ type: [String], example: ['LITTER_TURNING'] })
  @IsOptionalNotNull()
  @IsArray()
  @ArrayMaxSize(20)
  @ArrayUnique()
  @Matches(/^[A-Z][A-Z_]{1,39}$/, { each: true })
  readonly tasksDone?: string[];

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsString()
  @Length(0, 1000)
  readonly notes?: string | null;

  @ApiPropertyOptional({ description: 'Only when the feed is more than the stock (422 INSUFFICIENT_STOCK)' })
  @IsOptionalNotNull()
  @ValidateNested()
  @Type(() => NegativeStockOverrideDto)
  readonly negativeStockOverride?: NegativeStockOverrideDto;
}

export class CreateDailyRecordDto extends EntryFieldsDto {
  @ApiPropertyOptional({ format: 'uuid', description: 'Client id: sending the same entry again is safe' })
  @IsOptionalNotNull()
  @IsUUID('all')
  readonly id?: string;

  @ApiProperty({ example: '2026-12-18', description: 'From the day of placement to today' })
  @IsLocalDate()
  readonly recordDate!: string;

  @ApiPropertyOptional({
    type: [CauseWithPhotosDto],
    description: 'Causes of the deaths; may cover only some',
  })
  @IsOptionalNotNull()
  @IsArray()
  @ArrayMaxSize(20)
  @ArrayUnique((d: CauseWithPhotosDto) => d?.causeId)
  @ValidateNested({ each: true })
  @Type(() => CauseWithPhotosDto)
  readonly mortalityDetails?: CauseWithPhotosDto[];

  @ApiPropertyOptional({ enum: MEMBER_SOURCES, default: EntrySource.WEB })
  @IsOptionalNotNull()
  @IsIn(MEMBER_SOURCES)
  readonly source?: EntrySource;

  @ApiPropertyOptional({
    example: '2026-12-18T04:02:11Z',
    description: 'When the entry was written on the device; decides whether it is late',
  })
  @IsOptionalNotNull()
  @IsISO8601({ strict: true })
  @Matches(/T.*(Z|[+-]\d{2}:\d{2})$/)
  readonly clientCreatedAt?: string;

  @ApiPropertyOptional({ example: 'কর্মী ছুটিতে ছিলেন', description: 'Required beyond the back-date window' })
  @IsOptionalNotNull()
  @IsString()
  @Length(1, 1000)
  @Matches(/\S/)
  readonly lateReason?: string;
}

export class UpdateDailyRecordDto extends EntryFieldsDto {
  @ApiPropertyOptional({
    type: [CauseCountDto],
    description: 'Causes of the deaths; may cover only some. Photos stay as they are',
  })
  @IsOptionalNotNull()
  @IsArray()
  @ArrayMaxSize(20)
  @ArrayUnique((d: CauseCountDto) => d?.causeId)
  @ValidateNested({ each: true })
  @Type(() => CauseCountDto)
  readonly mortalityDetails?: CauseCountDto[];

  @ApiPropertyOptional({ example: 1, description: 'Or If-Match (APIEndpoint §1.6)' })
  @IsOptionalNotNull()
  @IsInt()
  @Min(1)
  readonly version?: number;

  @ApiPropertyOptional({
    example: '2026-12-18T14:10:00Z',
    description: 'When it was corrected on the device; decides whether that was still the same day',
  })
  @IsOptionalNotNull()
  @IsISO8601({ strict: true })
  @Matches(/T.*(Z|[+-]\d{2}:\d{2})$/)
  readonly clientEditedAt?: string;

  @ApiPropertyOptional({ example: 'ভুল সংখ্যা সংশোধন', description: 'Required for a past day' })
  @IsOptionalNotNull()
  @IsString()
  @Length(1, 1000)
  @Matches(/\S/)
  readonly reason?: string;
}

export class AddMortalityDetailDto extends CauseWithPhotosDto {
  @ApiPropertyOptional({ format: 'uuid', description: 'Client id: sending the same one again is safe' })
  @IsOptionalNotNull()
  @IsUUID('all')
  readonly id?: string;

  @ApiPropertyOptional({
    example: '2026-12-18T14:10:00Z',
    description: 'When the cause was added on the device; decides whether that was still the same day',
  })
  @IsOptionalNotNull()
  @IsISO8601({ strict: true })
  @Matches(/T.*(Z|[+-]\d{2}:\d{2})$/)
  readonly clientCreatedAt?: string;
}

export class ListDailyRecordsQuery extends PaginationQuery {
  @ApiPropertyOptional({ example: '2026-12-01' })
  @IsOptionalNotNull()
  @IsLocalDate()
  readonly from?: string;

  @ApiPropertyOptional({ example: '2026-12-18' })
  @IsOptionalNotNull()
  @IsLocalDate()
  readonly to?: string;
}

export class PrefillQuery {
  @ApiPropertyOptional({ example: '2026-12-18', description: 'Default: today' })
  @IsOptionalNotNull()
  @IsLocalDate()
  readonly date?: string;
}
