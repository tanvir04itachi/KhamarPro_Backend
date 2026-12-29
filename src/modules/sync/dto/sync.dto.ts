import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  SYNC_DEFAULT_PAGE,
  SYNC_ENTITIES,
  SYNC_MAX_OPS,
  SYNC_MAX_PAGE,
  SYNC_PROTOCOL_VERSION,
  SyncOpStatus,
  SyncOpType,
} from '@khamarpro/shared';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsIn,
  IsInt,
  IsISO8601,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Matches,
  Max,
  Min,
} from 'class-validator';

import { IsOptionalNotNull } from '../../../common/validation/is-optional-not-null';

const OP_TYPES = Object.keys(SyncOpType) as SyncOpType[];
const MAX_FIELDS = 50;

/** One entry of the outbox. Checked one by one: a bad op is REJECTED, it does not stop the others. */
export class SyncOpDto {
  @ApiProperty({ format: 'uuid', description: 'Unique per op; the same one again is DUPLICATE' })
  @IsUUID('all')
  readonly opId!: string;

  @ApiProperty({ enum: Object.keys(SYNC_ENTITIES) })
  @IsString()
  @Length(1, 60)
  readonly entity!: string;

  @ApiProperty({ enum: OP_TYPES })
  @IsIn(OP_TYPES)
  readonly op!: SyncOpType;

  @ApiProperty({ format: 'uuid', description: 'Id of the record, made on the device' })
  @IsUUID('all')
  readonly id!: string;

  @ApiProperty({ format: 'uuid' })
  @IsUUID('all')
  readonly tenantId!: string;

  @ApiPropertyOptional({
    type: Number,
    nullable: true,
    description: 'The version the device last saw; null when it never got one',
  })
  @IsOptional()
  @IsInt()
  @Min(1)
  readonly baseVersion?: number | null;

  @ApiPropertyOptional({ type: [String], nullable: true, description: 'Of an edit: only these are applied' })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(MAX_FIELDS)
  @IsString({ each: true })
  readonly changedFields?: string[] | null;

  @ApiPropertyOptional({ type: 'object', additionalProperties: true, description: 'Fields as in REST' })
  @IsOptional()
  @IsObject()
  readonly payload?: Record<string, unknown> | null;
}

export class PushDto {
  @ApiProperty({ format: 'uuid', description: 'The device of the access token' })
  @IsUUID('all')
  readonly deviceId!: string;

  @ApiProperty({ example: SYNC_PROTOCOL_VERSION })
  @IsInt()
  @Min(1)
  readonly protocolVersion!: number;

  @ApiProperty({ example: '2026-12-18T09:20:00Z' })
  @IsISO8601({ strict: true })
  @Matches(/T.*(Z|[+-]\d{2}:\d{2})$/)
  readonly clientTime!: string;

  @ApiProperty({ type: [SyncOpDto], maxItems: SYNC_MAX_OPS, description: 'In outbox order' })
  @IsArray()
  @ArrayMaxSize(SYNC_MAX_OPS)
  readonly ops!: unknown[];
}

export class PullQuery {
  @ApiPropertyOptional({
    description: 'nextToken of the last pull; left out or 0: everything',
    example: 's_000000000004f2a1.9c1e6a0b7d42',
  })
  @IsOptionalNotNull()
  @IsString()
  @Length(1, 60)
  readonly since?: string;

  @ApiPropertyOptional({ default: SYNC_DEFAULT_PAGE, minimum: 1, maximum: SYNC_MAX_PAGE })
  @IsOptionalNotNull()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(SYNC_MAX_PAGE)
  readonly limit?: number;
}

export class StatusQuery {
  @ApiPropertyOptional({ description: 'The stored pull token, to learn whether it still works' })
  @IsOptionalNotNull()
  @IsString()
  @Length(1, 60)
  readonly since?: string;
}

export class SyncWarningResponse {
  @ApiProperty({ example: 'CONFLICT_FLAGGED' }) readonly code!: string;
  @ApiProperty() readonly message!: string;
}

export class SyncErrorResponse {
  @ApiProperty({ example: 'POPULATION_EXCEEDED' }) readonly code!: string;
  @ApiProperty() readonly message!: string;
  @ApiProperty({ type: [Object] }) readonly details!: readonly object[];
}

export class SyncResultResponse {
  @ApiProperty({ type: String, nullable: true, description: 'null when the op had no usable opId' })
  readonly opId!: string | null;
  @ApiProperty({ enum: Object.keys(SyncOpStatus) }) readonly status!: SyncOpStatus;
  @ApiPropertyOptional({ format: 'uuid' }) readonly id?: string;
  @ApiPropertyOptional({ type: Number, nullable: true, example: 3 }) readonly serverVersion?: number | null;
  @ApiPropertyOptional({ type: [SyncWarningResponse] }) readonly warnings?: readonly SyncWarningResponse[];
  @ApiPropertyOptional({
    type: 'object',
    additionalProperties: true,
    description: 'The record as in REST. With MERGED, CONFLICT_FLAGGED and a new batch',
  })
  readonly serverRow?: object;
  @ApiPropertyOptional({ type: SyncErrorResponse, description: 'With REJECTED' })
  readonly error?: SyncErrorResponse;
}

export class PushResponse {
  @ApiProperty({ type: [SyncResultResponse], description: 'One per op, in the same order' })
  readonly results!: readonly SyncResultResponse[];
  @ApiProperty({ example: 's_000000000004f2a1', description: 'End of the feed; not a pull token' })
  readonly serverToken!: string;
  @ApiProperty() readonly serverTime!: string;
  @ApiProperty({ description: 'The device clock is more than a day off' })
  readonly clientTimeSkew!: boolean;
}

export class SyncChangeResponse {
  @ApiProperty({ enum: Object.keys(SYNC_ENTITIES) }) readonly entity!: string;
  @ApiProperty() readonly id!: string;
  @ApiProperty({ enum: ['UPSERT', 'DELETE'] }) readonly op!: 'UPSERT' | 'DELETE';
  @ApiProperty() readonly version!: number;
  @ApiProperty() readonly seq!: number;
  @ApiPropertyOptional({ type: 'object', additionalProperties: true, description: 'Not with DELETE' })
  readonly row?: object;
}

export class RevokedScopeResponse {
  @ApiProperty({ format: 'uuid' }) readonly tenantId!: string;
  @ApiProperty({ enum: ['CONSENT_REVOKED', 'ACCESS_ENDED'] })
  readonly reason!: 'CONSENT_REVOKED' | 'ACCESS_ENDED';
}

export class PullResponse {
  @ApiProperty({ type: [SyncChangeResponse] }) readonly changes!: readonly SyncChangeResponse[];
  @ApiProperty({ example: 's_000000000004f3c0.9c1e6a0b7d42' }) readonly nextToken!: string;
  @ApiProperty() readonly hasMore!: boolean;
  @ApiProperty({
    description:
      'The token no longer fits: delete the synced rows (not the outbox) before applying this page',
  })
  readonly fullResync!: boolean;
  @ApiProperty({ type: [RevokedScopeResponse], description: 'Delete every row of these tenants first' })
  readonly revokedScopes!: readonly RevokedScopeResponse[];
  @ApiProperty({ example: '2026-12-10.3' }) readonly catalogVersion!: string;
  @ApiProperty({ example: '1.0.0' }) readonly minAppVersion!: string;
}

export class SyncStatusResponse {
  @ApiProperty() readonly serverTime!: string;
  @ApiProperty({ example: SYNC_PROTOCOL_VERSION }) readonly protocolVersion!: number;
  @ApiProperty({ example: '1.0.0' }) readonly minAppVersion!: string;
  @ApiProperty({ example: '2026-12-10.3' }) readonly catalogVersion!: string;
  @ApiProperty({ description: 'The next pull with this token starts from the beginning' })
  readonly fullResyncRequired!: boolean;
}
