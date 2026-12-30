import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { HealthEventType } from '@prisma/client';

import { IsLocalDate } from '../../../common/validation/is-local-date';
import { IsOptionalNotNull } from '../../../common/validation/is-optional-not-null';

export class WithdrawalStatusQuery {
  @ApiPropertyOptional({ example: '2026-12-31', description: 'The day of the sale; today when left out' })
  @IsOptionalNotNull()
  @IsLocalDate()
  readonly date?: string;
}

const uuid = { type: String, format: 'uuid', nullable: true } as const;

export class WithdrawalProductResponse {
  @ApiProperty({ format: 'uuid' }) readonly healthEventId!: string;
  @ApiProperty({ enum: HealthEventType }) readonly type!: HealthEventType;
  @ApiProperty({ example: '2026-12-10' }) readonly eventDate!: string;
  @ApiProperty({ type: Number, nullable: true }) readonly durationDays!: number | null;
  @ApiProperty(uuid) readonly productId!: string | null;
  @ApiProperty(uuid) readonly itemId!: string | null;
  @ApiProperty({ example: 'Tylosin' }) readonly productName!: string;
  @ApiProperty({ type: Number, nullable: true, example: 7, description: 'Null: not known' })
  readonly withdrawalDays!: number | null;
  @ApiProperty({ type: String, nullable: true, example: '2026-12-17', description: 'The last day' })
  readonly withdrawalUntil!: string | null;
  @ApiProperty({ type: Boolean, description: 'Approved by an expert' })
  readonly withdrawalVerified!: boolean | null;
}

export class WithdrawalStatusResponse {
  @ApiProperty({ format: 'uuid' }) readonly batchId!: string;
  @ApiProperty({ example: '2026-12-15' }) readonly date!: string;
  @ApiProperty({ description: 'Approved data forbids a sale on that day (BR-04)' })
  readonly blocked!: boolean;
  @ApiProperty({
    type: String,
    nullable: true,
    example: '2026-12-17',
    description: 'The last day of the block; the day after is free',
  })
  readonly blockedUntil!: string | null;
  @ApiProperty({ description: 'Something without approved data: ask a vet before selling (FR-HLT-18)' })
  readonly needsVetConfirmation!: boolean;
  @ApiProperty({
    type: String,
    nullable: true,
    description: 'The last day by unapproved data; null when nothing is unapproved or a period is not known',
  })
  readonly unverifiedUntil!: string | null;
  @ApiProperty({ description: 'False as long as one of the products has no approved data' })
  readonly verified!: boolean;
  @ApiProperty({ type: [WithdrawalProductResponse], description: 'What still counts on that day' })
  readonly products!: readonly WithdrawalProductResponse[];
}
