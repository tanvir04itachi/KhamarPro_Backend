import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { AlertSeverity, AlertType, BatchStatus, DealerLinkStatus } from '@prisma/client';
import { ConsentScope, shareableScopes } from '@khamarpro/shared';
import { ArrayUnique, IsArray, IsIn, IsString, Length, Matches } from 'class-validator';

import { PaginationQuery } from '../../../common/dto/pagination.dto';
import { IsBdMobile } from '../../../common/validation/is-bd-mobile';
import { IsOptionalNotNull } from '../../../common/validation/is-optional-not-null';

const SCOPES = shareableScopes('DEALER');
const STATUSES = Object.values(DealerLinkStatus);
export const OWED_BY = ['FARMER', 'DEALER', 'NONE'] as const;
export type OwedBy = (typeof OWED_BY)[number];

export class InviteFarmerDto {
  @ApiProperty({ example: '+8801912345678' })
  @IsBdMobile()
  readonly mobile!: string;

  @ApiProperty({ example: 'সালমা বেগম' })
  @IsString()
  @Length(1, 120)
  @Matches(/\S/)
  readonly farmerName!: string;

  @ApiPropertyOptional({
    enum: SCOPES,
    isArray: true,
    description: 'Default BATCH_STATUS, MORTALITY, ALERTS. The own account is always part of it',
  })
  @IsOptionalNotNull()
  @IsArray()
  @ArrayUnique()
  @IsIn(SCOPES, { each: true })
  readonly requestedScopes?: ConsentScope[];
}

export class ListLinksQuery extends PaginationQuery {
  @ApiPropertyOptional({ enum: STATUSES })
  @IsOptionalNotNull()
  @IsIn(STATUSES)
  readonly status?: DealerLinkStatus;
}

export class DealerLinkResponse {
  @ApiProperty({ format: 'uuid' }) readonly id!: string;
  @ApiProperty({ example: 'সালমা বেগম' }) readonly farmerName!: string;
  @ApiProperty({ example: '+8801912345678' }) readonly mobile!: string;
  @ApiProperty({ enum: STATUSES }) readonly status!: DealerLinkStatus;
  @ApiProperty({ description: 'False: the number has no farm on KhamarPro yet' })
  readonly registered!: boolean;
  @ApiProperty({ enum: SCOPES, isArray: true, description: 'What the farm shares now' })
  readonly scopes!: readonly ConsentScope[];
  @ApiProperty({ example: '5000.00', description: 'Below zero: the dealer owes the farmer' })
  readonly balance!: string;
  @ApiProperty({ enum: OWED_BY }) readonly owedBy!: OwedBy;
  @ApiProperty() readonly invitedAt!: string;
  @ApiProperty({ description: 'The last invitation; another one after a day' })
  readonly smsSentAt!: string;
  @ApiProperty({ type: String, nullable: true, description: 'The farm agreed for the first time' })
  readonly linkedAt!: string | null;
  @ApiProperty({ example: 1 }) readonly version!: number;
}

export class SharedAlertResponse {
  @ApiProperty({ format: 'uuid' }) readonly id!: string;
  @ApiProperty({ type: String, format: 'uuid', nullable: true }) readonly batchId!: string | null;
  @ApiProperty({ enum: AlertType }) readonly type!: AlertType;
  @ApiProperty({ enum: AlertSeverity }) readonly severity!: AlertSeverity;
  @ApiProperty({ type: 'object', additionalProperties: true }) readonly params!: unknown;
  @ApiProperty() readonly firstSeenAt!: string;
}

export class FarmerViewResponse {
  @ApiProperty({ format: 'uuid' }) readonly linkId!: string;
  @ApiProperty() readonly farmerName!: string;
  @ApiProperty({ description: 'The name of the business of the farmer' }) readonly businessName!: string;
  @ApiProperty({ example: '+8801912345678' }) readonly mobile!: string;
  @ApiProperty({ enum: SCOPES, isArray: true }) readonly scopes!: readonly ConsentScope[];
  @ApiProperty({ example: '5000.00' }) readonly balance!: string;
  @ApiProperty({ enum: OWED_BY }) readonly owedBy!: OwedBy;
  @ApiProperty({ type: [SharedAlertResponse], nullable: true, description: 'Null: not shared' })
  readonly alerts!: readonly SharedAlertResponse[] | null;
}

export class SharedBatchResponse {
  @ApiProperty({ format: 'uuid' }) readonly id!: string;
  @ApiProperty({ example: 'BR-2612-01' }) readonly code!: string;
  @ApiProperty({ type: String, nullable: true }) readonly name!: string | null;
  @ApiProperty({ format: 'uuid' }) readonly farmId!: string;
  @ApiProperty() readonly farmName!: string;
  @ApiProperty() readonly unitName!: string;
  @ApiProperty({ format: 'uuid' }) readonly speciesId!: string;
  @ApiProperty({ enum: BatchStatus }) readonly status!: BatchStatus;
  @ApiProperty({ example: '2026-12-10' }) readonly startDate!: string;
  @ApiProperty({ type: Number, nullable: true }) readonly ageDays!: number | null;
  @ApiProperty({ type: String, nullable: true }) readonly stage!: string | null;
  @ApiProperty() readonly initialQty!: number;
  @ApiProperty({ type: Number, nullable: true }) readonly population!: number | null;
  @ApiProperty({ type: Number, nullable: true, description: 'Null unless MORTALITY is shared' })
  readonly deaths!: number | null;
  @ApiProperty({ type: String, nullable: true, example: '4.70', description: 'As deaths' })
  readonly mortalityPct!: string | null;
}
