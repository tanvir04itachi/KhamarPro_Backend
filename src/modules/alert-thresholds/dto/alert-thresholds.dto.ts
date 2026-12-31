import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { AlertSeverity, AlertType, SpeciesGroup, ThresholdScope } from '@prisma/client';
import { IsIn, IsObject, IsUUID, ValidateIf } from 'class-validator';

import { IsOptionalNotNull } from '../../../common/validation/is-optional-not-null';
import { SETTABLE_TYPES, type ThresholdLevel } from '../domain/threshold.rules';

const LEVELS: readonly ThresholdLevel[] = ['PLATFORM', 'TEMPLATE', 'TENANT', 'FARM', 'BATCH'];
const PARAMS = { type: 'object', additionalProperties: true, example: { deviationPctAbove: '15' } } as const;

export class ThresholdsQuery {
  @ApiPropertyOptional({ format: 'uuid', description: 'Without a farm and a batch: those of the tenant' })
  @IsOptionalNotNull()
  @IsUUID('all')
  readonly farmId?: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptionalNotNull()
  @IsUUID('all')
  readonly batchId?: string;
}

export class SetThresholdDto {
  @ApiProperty({ enum: ThresholdScope })
  @IsIn(Object.values(ThresholdScope))
  readonly scope!: ThresholdScope;

  @ApiPropertyOptional({ format: 'uuid', description: 'The farm or batch; left out for TENANT' })
  @IsOptionalNotNull()
  @IsUUID('all')
  readonly scopeId?: string;

  @ApiProperty({ enum: SETTABLE_TYPES })
  @IsIn(SETTABLE_TYPES)
  readonly type!: AlertType;

  @ApiProperty({ ...PARAMS, nullable: true, description: 'Only what differs; null goes back to the default' })
  @ValidateIf((_, value) => value !== null)
  @IsObject()
  readonly params!: Record<string, unknown> | null;
}

export class ThresholdLevelResponse {
  @ApiProperty({ enum: LEVELS }) readonly level!: ThresholdLevel;
  @ApiProperty(PARAMS) readonly params!: Readonly<Record<string, unknown>>;
}

export class ThresholdResponse {
  @ApiProperty({ enum: AlertType }) readonly type!: AlertType;
  @ApiProperty({ enum: SpeciesGroup, nullable: true, description: 'null: every species' })
  readonly speciesGroup!: SpeciesGroup | null;
  @ApiProperty({ enum: AlertSeverity }) readonly severity!: AlertSeverity;
  @ApiProperty({ ...PARAMS, description: 'What applies' }) readonly params!: Readonly<
    Record<string, unknown>
  >;
  @ApiProperty({ enum: LEVELS, description: 'The most specific level that says something' })
  readonly level!: ThresholdLevel;
  @ApiProperty({ type: [ThresholdLevelResponse], description: 'Every level that says something' })
  readonly levels!: readonly ThresholdLevelResponse[];
}
