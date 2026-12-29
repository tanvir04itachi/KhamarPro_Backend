import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsInt, IsISO8601, IsOptional, IsUUID, Matches, Max, Min } from 'class-validator';

import { PaginationQuery } from '../../../common/dto/pagination.dto';
import { FinanceField } from '../../../common/finance/finance-field';
import { IsDecimalString } from '../../../common/validation/is-decimal-string';
import { IsLocalDate } from '../../../common/validation/is-local-date';
import { IsOptionalNotNull } from '../../../common/validation/is-optional-not-null';
import { PersonResponse } from './daily-record.response';

/** An instant with its zone; a time without one would be read in the zone of the server. */
const ZONED = /T.*(Z|[+-]\d{2}:\d{2})$/;
/** 366 days. */
const MAX_MINUTES = 527_040;

class OutageDetailsDto {
  @ApiPropertyOptional({
    nullable: true,
    example: '2027-05-12T14:30:00+06:00',
    description: 'Empty: still out',
  })
  @IsOptional()
  @IsISO8601({ strict: true })
  @Matches(ZONED)
  readonly endAt?: string | null;

  @ApiPropertyOptional({ default: 0, example: 120 })
  @IsOptionalNotNull()
  @IsInt()
  @Min(0)
  @Max(MAX_MINUTES)
  readonly generatorMinutes?: number;

  @ApiPropertyOptional({ nullable: true, example: '4' })
  @IsOptional()
  @IsDecimalString({ scale: 2, min: '0', max: '999999.99' })
  readonly fuelLitres?: string | null;

  @ApiPropertyOptional({ nullable: true, example: '440', description: 'Total cost of the fuel, BDT' })
  @IsOptional()
  @IsDecimalString({ scale: 2, min: '0', max: '9999999999.99' })
  readonly fuelCost?: string | null;
}

export class CreatePowerOutageDto extends OutageDetailsDto {
  @ApiPropertyOptional({ format: 'uuid', description: 'Client id: sending the same outage again is safe' })
  @IsOptionalNotNull()
  @IsUUID('all')
  readonly id?: string;

  @ApiProperty({ example: '2027-05-12T11:30:00+06:00' })
  @IsISO8601({ strict: true })
  @Matches(ZONED)
  readonly startAt!: string;
}

/** A field left out stays; null clears an optional one. */
export class UpdatePowerOutageDto extends OutageDetailsDto {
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
  @Matches(ZONED)
  readonly clientEditedAt?: string;

  @ApiPropertyOptional({ example: '2027-05-12T11:30:00+06:00' })
  @IsOptionalNotNull()
  @IsISO8601({ strict: true })
  @Matches(ZONED)
  readonly startAt?: string;
}

/** An outage belongs to the day it started. */
export class OutagePeriodQuery {
  @ApiPropertyOptional({ example: '2027-05-01' })
  @IsOptionalNotNull()
  @IsLocalDate()
  readonly from?: string;

  @ApiPropertyOptional({ example: '2027-05-31' })
  @IsOptionalNotNull()
  @IsLocalDate()
  readonly to?: string;
}

export class ListPowerOutagesQuery extends PaginationQuery {
  @ApiPropertyOptional({ example: '2027-05-01' })
  @IsOptionalNotNull()
  @IsLocalDate()
  readonly from?: string;

  @ApiPropertyOptional({ example: '2027-05-31' })
  @IsOptionalNotNull()
  @IsLocalDate()
  readonly to?: string;
}

export class OutageBatchResponse {
  @ApiProperty({ format: 'uuid' }) readonly batchId!: string;
  @ApiProperty({ example: 'BR-2705-01' }) readonly code!: string;
  @ApiProperty({ type: String, nullable: true }) readonly name!: string | null;

  @ApiProperty({ type: String, nullable: true, example: '220.00', description: 'Needs finance.view' })
  @FinanceField()
  readonly fuelCost!: string | null;
}

export class PowerOutageResponse {
  @ApiProperty({ format: 'uuid' }) readonly id!: string;
  @ApiProperty({ format: 'uuid' }) readonly farmId!: string;
  @ApiProperty() readonly startAt!: string;
  @ApiProperty({ type: String, nullable: true }) readonly endAt!: string | null;
  @ApiProperty({ example: 180, description: 'Until now while the power is still out' })
  readonly durationMinutes!: number;
  @ApiProperty({ example: 120 }) readonly generatorMinutes!: number;
  @ApiProperty({ type: String, nullable: true, example: '4.00' }) readonly fuelLitres!: string | null;

  @ApiProperty({ type: String, nullable: true, example: '440.00', description: 'Needs finance.view' })
  @FinanceField()
  readonly fuelCost!: string | null;

  @ApiProperty({
    type: [OutageBatchResponse],
    description: 'Batches on the farm on those days, which share the fuel cost by population-days',
  })
  readonly batches!: readonly OutageBatchResponse[];
  @ApiProperty({ type: PersonResponse }) readonly recordedBy!: PersonResponse;
  @ApiProperty({ example: 1 }) readonly version!: number;
  @ApiProperty() readonly createdAt!: string;
  @ApiProperty() readonly updatedAt!: string;
}

export class PowerOutageSummaryResponse {
  @ApiProperty({ example: 12 }) readonly count!: number;
  @ApiProperty({ example: 2760 }) readonly durationMinutes!: number;
  @ApiProperty({ example: 1860 }) readonly generatorMinutes!: number;
  @ApiProperty({ example: '62.00' }) readonly fuelLitres!: string;

  @ApiProperty({ example: '6820.00', description: 'Needs finance.view' })
  @FinanceField()
  readonly fuelCost!: string;
}
