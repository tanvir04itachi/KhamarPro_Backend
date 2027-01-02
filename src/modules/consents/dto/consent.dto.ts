import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { ConsentScope, type GranteeType } from '@khamarpro/shared';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsEnum, IsInt, IsOptional, IsUUID, Min } from 'class-validator';

import { IsOptionalNotNull } from '../../../common/validation/is-optional-not-null';
import { CONSENT_STATUSES, type ConsentStatus } from '../domain/consent.rules';

const SCOPES = Object.keys(ConsentScope);
const GRANTEES = ['DEALER', 'PROGRAMME', 'CONTRACT_COMPANY'];

class ConsentChoiceDto {
  @ApiPropertyOptional({
    enum: SCOPES,
    isArray: true,
    description: 'What to share, from availableScopes. A dealer always keeps LEDGER_SELF.',
  })
  @IsOptionalNotNull()
  @IsArray()
  @ArrayMaxSize(20)
  @IsEnum(ConsentScope, { each: true })
  readonly scopes?: ConsentScope[];

  @ApiPropertyOptional({
    type: [String],
    format: 'uuid',
    nullable: true,
    description: 'Only these farms; null = every farm, also later ones',
  })
  @IsOptional()
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(50)
  @IsUUID('all', { each: true })
  readonly farmIds?: string[] | null;
}

/** Left out: exactly what was asked for, for every farm. */
export class AcceptConsentRequestDto extends ConsentChoiceDto {}

/** Fields left out stay as they are. */
export class UpdateConsentDto extends ConsentChoiceDto {
  @ApiPropertyOptional({ description: 'The version that was edited, unless sent as If-Match' })
  @IsOptionalNotNull()
  @IsInt()
  @Min(1)
  readonly version?: number;
}

export class ConsentRequestResponse {
  @ApiProperty({ format: 'uuid' }) readonly id!: string;
  @ApiProperty({ format: 'uuid' }) readonly requesterTenantId!: string;
  @ApiProperty({ example: 'আল-আমিন ফিড হাউস' }) readonly requesterName!: string;
  @ApiProperty({ enum: GRANTEES }) readonly requesterType!: GranteeType;
  @ApiProperty({ enum: SCOPES, isArray: true }) readonly requestedScopes!: readonly ConsentScope[];
  @ApiProperty({
    enum: SCOPES,
    isArray: true,
    description: 'All the owner can share with this kind of partner',
  })
  readonly availableScopes!: readonly ConsentScope[];
  @ApiProperty({ nullable: true }) readonly message!: string | null;
  @ApiProperty() readonly createdAt!: string;
}

export class ConsentResponse {
  @ApiProperty({ format: 'uuid' }) readonly id!: string;
  @ApiProperty({ format: 'uuid' }) readonly granteeTenantId!: string;
  @ApiProperty({ example: 'আল-আমিন ফিড হাউস' }) readonly granteeName!: string;
  @ApiProperty({ enum: GRANTEES }) readonly granteeType!: string;
  @ApiProperty({ enum: SCOPES, isArray: true }) readonly scopes!: readonly ConsentScope[];
  @ApiProperty({ enum: SCOPES, isArray: true }) readonly availableScopes!: readonly ConsentScope[];
  @ApiProperty({ type: [String], nullable: true, description: 'null = every farm' })
  readonly farmIds!: readonly string[] | null;
  @ApiProperty({ enum: CONSENT_STATUSES }) readonly status!: ConsentStatus;
  @ApiProperty({ enum: ['ON_SCREEN', 'PAPER_PHOTO', 'SMS'] }) readonly method!: string;
  @ApiProperty() readonly grantedAt!: string;
  @ApiProperty({ nullable: true }) readonly expiresAt!: string | null;
  @ApiProperty({ nullable: true, description: 'When the access ended' }) readonly revokedAt!: string | null;
  @ApiProperty() readonly version!: number;
}
