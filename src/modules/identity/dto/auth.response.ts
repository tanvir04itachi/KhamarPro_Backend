import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Role, TenantType } from '@prisma/client';

export class TokenPairResponse {
  @ApiProperty({ example: 'eyJ…' }) readonly accessToken!: string;
  @ApiProperty({ example: 900 }) readonly accessExpiresIn!: number;
  @ApiPropertyOptional({
    example: 'rt_…',
    description: 'Omitted for X-Client: web (set as a cookie instead)',
  })
  readonly refreshToken?: string;
  @ApiProperty({ example: 2592000 }) readonly refreshExpiresIn!: number;
}

export class AuthUserResponse {
  @ApiProperty({ format: 'uuid' }) readonly id!: string;
  @ApiProperty({ nullable: true, example: 'রহিম উদ্দিন' }) readonly name!: string | null;
  @ApiProperty({ example: 'bn' }) readonly language!: string;
}

export class AuthTenantResponse {
  @ApiProperty({ format: 'uuid' }) readonly id!: string;
  @ApiProperty({ enum: TenantType }) readonly type!: TenantType;
  @ApiProperty({ example: 'মদিনা খামার' }) readonly name!: string;
  @ApiProperty({ enum: Role }) readonly role!: Role;
}

export class LoginResponse extends TokenPairResponse {
  @ApiProperty({ type: AuthUserResponse }) readonly user!: AuthUserResponse;
  @ApiProperty({ type: [AuthTenantResponse] }) readonly tenants!: readonly AuthTenantResponse[];
}

export class SignupPendingResponse {
  @ApiProperty({ example: 'st_…' }) readonly signupToken!: string;
  @ApiProperty({ example: true }) readonly isNewUser!: true;
}
