import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Role } from '@prisma/client';
import { ArrayMaxSize, IsArray, IsBoolean, IsIn, IsOptional, IsUUID } from 'class-validator';

import { IsBdMobile } from '../../../common/validation/is-bd-mobile';
import { INVITABLE_ROLES, type InvitableRole } from '../domain/invitation.rules';
import { FarmScopeResponse } from './me.dto';

export class CreateInvitationDto {
  @ApiProperty({ example: '+8801812345678' })
  @IsBdMobile()
  readonly mobile!: string;

  @ApiProperty({ enum: INVITABLE_ROLES, example: 'WORKER' })
  @IsIn(INVITABLE_ROLES)
  readonly role!: InvitableRole;

  @ApiProperty({ type: [String], format: 'uuid', description: 'Farms the member may work on' })
  @IsArray()
  @ArrayMaxSize(50)
  @IsUUID('all', { each: true })
  readonly farmIds!: string[];

  @ApiPropertyOptional({
    type: [String],
    format: 'uuid',
    description: 'Limits a farm of farmIds to these units; a farm without any opens whole',
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(200)
  @IsUUID('all', { each: true })
  readonly unitIds?: string[];

  @ApiPropertyOptional({ default: false, description: 'MANAGER only (SRS §3.2)' })
  @IsOptional()
  @IsBoolean()
  readonly canViewFinance?: boolean;
}

export class TeamMemberResponse {
  @ApiProperty({ format: 'uuid', nullable: true, description: 'null for a pending invitation' })
  readonly userId!: string | null;
  @ApiProperty({ format: 'uuid', nullable: true, description: 'Pending invitations only' })
  readonly invitationId!: string | null;
  @ApiProperty({ nullable: true }) readonly name!: string | null;
  @ApiProperty({ example: '+8801812345678' }) readonly mobile!: string;
  @ApiProperty({ enum: Role }) readonly role!: Role;
  @ApiProperty() readonly canViewFinance!: boolean;
  @ApiProperty({ enum: ['ACTIVE', 'DEACTIVATED', 'INVITED'] }) readonly status!: string;
  @ApiProperty({ type: [FarmScopeResponse], nullable: true, description: 'null = every farm' })
  readonly farms!: readonly FarmScopeResponse[] | null;
  @ApiProperty({ nullable: true }) readonly joinedAt!: string | null;
  @ApiProperty({ nullable: true, description: 'Invitations only' }) readonly expiresAt!: string | null;
}

export class RecoveryCodeResponse {
  @ApiProperty({ example: 'K7QM3XPA', description: 'Shown once; read it to the member' })
  readonly code!: string;
  @ApiProperty() readonly expiresAt!: string;
  @ApiProperty({ example: 600 }) readonly expiresInSec!: number;
}

export class AcceptInvitationResponse {
  @ApiProperty({ format: 'uuid' }) readonly id!: string;
  @ApiProperty() readonly type!: string;
  @ApiProperty() readonly name!: string;
  @ApiProperty({ enum: Role }) readonly role!: Role;
}
