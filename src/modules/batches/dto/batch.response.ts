import { ApiProperty } from '@nestjs/swagger';
import { BatchStatus, CultureMode, FundingType } from '@prisma/client';

import { FinanceField } from '../../../common/auth';
import { type TemplateSnapshot } from '../../catalog';
import { ExtraCostDto } from './batch.dto';

const FINANCE = { required: false, description: 'Only with finance.view' };

export class BatchResponse {
  @ApiProperty({ format: 'uuid' }) readonly id!: string;
  @ApiProperty({ example: 'BR-2612-01' }) readonly code!: string;
  @ApiProperty({ type: String, nullable: true }) readonly name!: string | null;
  @ApiProperty({ format: 'uuid' }) readonly farmId!: string;
  @ApiProperty({ format: 'uuid' }) readonly unitId!: string;
  @ApiProperty({ format: 'uuid' }) readonly speciesId!: string;
  @ApiProperty({ type: String, format: 'uuid', nullable: true }) readonly breedId!: string | null;
  @ApiProperty({ enum: BatchStatus }) readonly status!: BatchStatus;
  @ApiProperty({ enum: CultureMode }) readonly cultureMode!: CultureMode;
  @ApiProperty({ enum: FundingType }) readonly fundingType!: FundingType;
  @ApiProperty({ type: String, format: 'uuid', nullable: true }) readonly dealerLinkId!: string | null;
  @ApiProperty({ format: 'date' }) readonly startDate!: string;
  @ApiProperty({ description: 'Day of placement = 0; stops when the batch closes' })
  readonly ageDays!: number;
  @ApiProperty({ type: String, nullable: true, example: 'BROODING' }) readonly stage!: string | null;
  @ApiProperty() readonly population!: number;
  @ApiProperty() readonly initialQty!: number;
  @ApiProperty({ type: String, nullable: true }) readonly initialAvgWeightKg!: string | null;
  @ApiProperty({ type: String, format: 'uuid', nullable: true })
  readonly sourceSupplierId!: string | null;
  @ApiProperty({ type: String, nullable: true }) readonly supplierBatchRef!: string | null;
  @ApiProperty({ type: String, nullable: true }) readonly notes!: string | null;
  @ApiProperty({ type: Number, nullable: true, description: 'Template version copied at creation' })
  readonly templateVersion!: number | null;
  @ApiProperty({ type: String, nullable: true }) readonly closedAt!: string | null;
  @ApiProperty({ type: String, nullable: true }) readonly closeGraceUntil!: string | null;
  @ApiProperty({ example: 1 }) readonly version!: number;
  @ApiProperty() readonly createdAt!: string;
  @ApiProperty() readonly updatedAt!: string;

  @FinanceField() @ApiProperty({ example: '40.00', ...FINANCE }) readonly unitCost!: string;
  @FinanceField() @ApiProperty({ type: [ExtraCostDto], ...FINANCE }) readonly extraCosts!: readonly {
    readonly category: string;
    readonly amount: string;
  }[];
  @FinanceField() @ApiProperty({ example: '40800.00', ...FINANCE }) readonly placementCost!: string;
}

export class BatchDetailResponse extends BatchResponse {
  @ApiProperty({
    type: 'object',
    additionalProperties: true,
    nullable: true,
    description: 'The template as it was at creation (INV-10): curves, schedule, thresholds, feedPhases',
  })
  readonly template!: TemplateSnapshot | null;
  @ApiProperty({
    required: false,
    example: 9,
    description: 'Tasks made from the template; only in the answer of POST /batches',
  })
  readonly scheduleTaskCount?: number;
}
