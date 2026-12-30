import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsInt,
  IsISO8601,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Matches,
  Max,
  Min,
} from 'class-validator';

import { PaginationQuery } from '../../../common/dto/pagination.dto';
import { IsDecimalString } from '../../../common/validation/is-decimal-string';
import { IsLocalDate } from '../../../common/validation/is-local-date';
import { IsOptionalNotNull } from '../../../common/validation/is-optional-not-null';

const MAX_SAMPLE = 100_000;
const MAX_INDIVIDUAL = 500;

export class CreateSampleDto {
  @ApiPropertyOptional({ format: 'uuid', description: 'Client id: sending the same sample again is safe' })
  @IsOptionalNotNull()
  @IsUUID('all')
  readonly id?: string;

  @ApiProperty({ example: '2026-12-24', description: 'From the day of placement to today' })
  @IsLocalDate()
  readonly sampleDate!: string;

  @ApiProperty({ example: 20, description: 'Animals weighed' })
  @IsInt()
  @Min(1)
  @Max(MAX_SAMPLE)
  readonly sampleCount!: number;

  @ApiPropertyOptional({ example: '19.600', description: 'May be left out with individual weights' })
  @IsOptionalNotNull()
  @IsDecimalString({ scale: 3, min: '0', exclusiveMin: true, max: '999999.999' })
  readonly totalWeightKg?: string;

  @ApiPropertyOptional({
    type: [String],
    example: ['0.980', '1.020'],
    description: 'One weight per animal; gives the uniformity (CV)',
  })
  @IsOptionalNotNull()
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(MAX_INDIVIDUAL)
  @IsDecimalString({ scale: 3, min: '0', exclusiveMin: true, max: '9999.999' }, { each: true })
  readonly individualWeightsKg?: string[];

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsString()
  @Length(0, 1000)
  readonly notes?: string | null;

  @ApiPropertyOptional({
    example: '2026-12-24T04:02:11Z',
    description: 'When it was written on the device; decides whether it is late',
  })
  @IsOptionalNotNull()
  @IsISO8601({ strict: true })
  @Matches(/T.*(Z|[+-]\d{2}:\d{2})$/)
  readonly clientCreatedAt?: string;
}

export class ListSamplesQuery extends PaginationQuery {
  @ApiPropertyOptional({ example: '2026-12-01' })
  @IsOptionalNotNull()
  @IsLocalDate()
  readonly from?: string;

  @ApiPropertyOptional({ example: '2026-12-28' })
  @IsOptionalNotNull()
  @IsLocalDate()
  readonly to?: string;
}

const text = (example: string, description?: string) => ({
  type: String,
  nullable: true,
  example,
  ...(description ? { description } : {}),
});

export class SamplePersonResponse {
  @ApiProperty({ format: 'uuid' }) readonly id!: string;
  @ApiProperty({ type: String, nullable: true }) readonly name!: string | null;
}

/** What was weighed. It never changes, so this is what the devices get. */
export class SampleResponse {
  @ApiProperty({ format: 'uuid' }) readonly id!: string;
  @ApiProperty({ format: 'uuid' }) readonly batchId!: string;
  @ApiProperty({ example: '2026-12-24' }) readonly sampleDate!: string;
  @ApiProperty({ example: 20 }) readonly sampleCount!: number;
  @ApiProperty({ example: '19.600' }) readonly totalWeightKg!: string;
  @ApiProperty({ type: [String], description: 'Empty when only the total was weighed' })
  readonly individualWeightsKg!: readonly string[];
  @ApiProperty({ example: '0.980' }) readonly avgWeightKg!: string;
  @ApiProperty({ example: '980.000' }) readonly avgWeightG!: string;
  @ApiProperty(text('8.40', 'Uniformity; needs at least 2 individual weights')) readonly cvPct!:
    string | null;
  @ApiProperty({ type: String, nullable: true }) readonly notes!: string | null;
  @ApiProperty({ example: 1, description: 'Always 1: a sample is never changed' }) readonly version!: number;
  @ApiProperty({ type: SamplePersonResponse }) readonly recordedBy!: SamplePersonResponse;
  @ApiProperty() readonly createdAt!: string;
}

/** With the figures that follow the batch: its placement day, template and deaths. */
export class SampleDetailResponse extends SampleResponse {
  @ApiProperty({ example: 21 }) readonly ageDays!: number;
  @ApiProperty(text('950.000', 'From the template of the batch')) readonly targetWeightG!: string | null;
  @ApiProperty(text('3.16', 'Above (+) or below (−) the target')) readonly deviationPct!: string | null;
  @ApiProperty({ example: 953, description: 'Living animals at the end of that day' })
  readonly population!: number;
  @ApiProperty({ example: '933.940', description: 'population × average weight' })
  readonly biomassKg!: string;
}

export class GrowthTargetResponse {
  @ApiProperty({ example: 21 }) readonly ageDays!: number;
  @ApiProperty({ example: '950.000' }) readonly weightG!: string;
}

export class GrowthPointResponse {
  @ApiProperty({ type: String, format: 'uuid', nullable: true, description: 'null: weight at placement' })
  readonly sampleId!: string | null;
  @ApiProperty({ example: '2026-12-24' }) readonly sampleDate!: string;
  @ApiProperty({ example: 21 }) readonly ageDays!: number;
  @ApiProperty({ example: '980.000' }) readonly avgWeightG!: string;
  @ApiProperty(text('950.000')) readonly targetWeightG!: string | null;
  @ApiProperty(text('3.16')) readonly deviationPct!: string | null;
  @ApiProperty(text('62.50', 'Since the point before')) readonly dailyGainG!: string | null;
}

export class GrowthCurveResponse {
  @ApiProperty({ format: 'uuid' }) readonly batchId!: string;
  @ApiProperty({ example: 25, description: 'Today, or on the closing day' }) readonly ageDays!: number;
  @ApiProperty({ type: [GrowthTargetResponse], description: 'Empty when the template has no weights' })
  readonly target!: readonly GrowthTargetResponse[];
  @ApiProperty({ type: [GrowthPointResponse], description: 'One per day, oldest first' })
  readonly actual!: readonly GrowthPointResponse[];
}
