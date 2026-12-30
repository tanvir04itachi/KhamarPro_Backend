import { ApiProperty } from '@nestjs/swagger';
import { IsString, Length, Matches } from 'class-validator';

/** BR-03: the user says that more was used than is in stock, and why. */
export class NegativeStockOverrideDto {
  @ApiProperty({ example: 'কেনার হিসাব এখনো লেখা হয়নি' })
  @IsString()
  @Length(1, 1000)
  @Matches(/\S/)
  readonly reason!: string;
}
