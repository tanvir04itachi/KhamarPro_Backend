import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsInt, IsString, IsUUID, Length, Matches, Max, Min } from 'class-validator';

import { IsDecimalString } from '../../../common/validation/is-decimal-string';
import { IsOptionalNotNull } from '../../../common/validation/is-optional-not-null';

const MAX_COUNT = 10_000_000;

/** What happened to the birds or fish still in the batch (BR-02, M-35). */
export class CloseBatchDto {
  @ApiPropertyOptional({ default: 0, description: 'Left over and culled' })
  @IsOptionalNotNull()
  @IsInt()
  @Min(0)
  @Max(MAX_COUNT)
  readonly culls?: number;

  @ApiPropertyOptional({ default: 0, description: 'Left over and consumed at home or lost' })
  @IsOptionalNotNull()
  @IsInt()
  @Min(0)
  @Max(MAX_COUNT)
  readonly lost?: number;

  @ApiPropertyOptional({ description: 'Required with culls or lost' })
  @IsOptionalNotNull()
  @IsString()
  @Length(1, 1000)
  @Matches(/\S/)
  readonly reason?: string;
}

/** Signed corrections to the totals of a closed batch (AC-13): -2 takes two away. */
export class CreateAdjustmentDto {
  @ApiPropertyOptional({ format: 'uuid', description: 'Client id: sending the same one again is safe' })
  @IsOptionalNotNull()
  @IsUUID('all')
  readonly id?: string;

  @ApiPropertyOptional({ default: 0, example: 2 })
  @IsOptionalNotNull()
  @IsInt()
  @Min(-MAX_COUNT)
  @Max(MAX_COUNT)
  readonly mortality?: number;

  @ApiPropertyOptional({ default: 0, example: 0 })
  @IsOptionalNotNull()
  @IsInt()
  @Min(-MAX_COUNT)
  @Max(MAX_COUNT)
  readonly culls?: number;

  @ApiPropertyOptional({ default: 0, example: -2 })
  @IsOptionalNotNull()
  @IsInt()
  @Min(-MAX_COUNT)
  @Max(MAX_COUNT)
  readonly lost?: number;

  @ApiPropertyOptional({ default: '0', example: '-50' })
  @IsOptionalNotNull()
  @IsDecimalString({ scale: 3, min: '-999999999.999', max: '999999999.999' })
  readonly feedKg?: string;

  @ApiProperty({ example: 'দুটি মৃত মুরগি ভুলে হারানো লেখা হয়েছিল' })
  @IsString()
  @Length(1, 1000)
  @Matches(/\S/)
  readonly reason!: string;
}

export class AdjustmentResponse {
  @ApiProperty({ format: 'uuid' }) readonly id!: string;
  @ApiProperty({ format: 'uuid' }) readonly batchId!: string;
  @ApiProperty() readonly mortality!: number;
  @ApiProperty() readonly culls!: number;
  @ApiProperty() readonly lost!: number;
  @ApiProperty({ example: '-50.000' }) readonly feedKg!: string;
  @ApiProperty() readonly reason!: string;
  @ApiProperty({ type: String, format: 'uuid', nullable: true }) readonly createdBy!: string | null;
  @ApiProperty() readonly createdAt!: string;
}
