import { ApiProperty } from '@nestjs/swagger';
import { Role } from '@prisma/client';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsDateString, IsIn, IsUUID } from 'class-validator';

import { IsBdMobile } from '../../../common/validation/is-bd-mobile';
import { GRANT_ROLES, type GrantRole } from '../domain/grant.rules';

export class CreateGrantDto {
  @ApiProperty({ example: '+8801912345678', description: 'The consultant must already have an account' })
  @IsBdMobile()
  readonly mobile!: string;

  @ApiProperty({ enum: GRANT_ROLES, example: 'VET' })
  @IsIn(GRANT_ROLES)
  readonly role!: GrantRole;

  @ApiProperty({ type: [String], format: 'uuid' })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(50)
  @IsUUID('all', { each: true })
  readonly farmIds!: string[];

  @ApiProperty({ example: '2027-01-03T18:00:00.000Z', description: 'In the future, at most 90 days ahead' })
  @IsDateString({ strict: true })
  readonly expiresAt!: string;
}

export class GrantResponse {
  @ApiProperty({ format: 'uuid' }) readonly id!: string;
  @ApiProperty({ format: 'uuid' }) readonly granteeUserId!: string;
  @ApiProperty({ nullable: true }) readonly name!: string | null;
  @ApiProperty() readonly mobile!: string;
  @ApiProperty({ enum: Role }) readonly role!: Role;
  @ApiProperty({ type: [String] }) readonly farmIds!: readonly string[];
  @ApiProperty() readonly expiresAt!: string;
  @ApiProperty({ nullable: true }) readonly revokedAt!: string | null;
  @ApiProperty({ enum: ['ACTIVE', 'EXPIRING_SOON', 'EXPIRED', 'REVOKED'] }) readonly status!: string;
  @ApiProperty() readonly createdAt!: string;
}
