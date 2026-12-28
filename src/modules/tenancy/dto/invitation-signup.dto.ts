import { ApiProperty } from '@nestjs/swagger';
import { IsIn, IsString, Length } from 'class-validator';

/** A new number joins the inviting tenant; it creates no tenant of its own. */
export class InvitationSignupDto {
  @ApiProperty({ example: 'st_eyJ…', description: 'From POST /auth/otp/verify for a new number; 15 min' })
  @IsString()
  @Length(10, 4096)
  readonly signupToken!: string;

  @ApiProperty({ example: 'করিম মিয়া' })
  @IsString()
  @Length(1, 100)
  readonly name!: string;

  @ApiProperty({ enum: ['bn', 'en'] })
  @IsIn(['bn', 'en'])
  readonly language!: 'bn' | 'en';

  @ApiProperty({ enum: ['BN', 'LATN'] })
  @IsIn(['BN', 'LATN'])
  readonly numerals!: 'BN' | 'LATN';
}
