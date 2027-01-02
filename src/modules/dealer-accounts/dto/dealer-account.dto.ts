import { ApiProperty } from '@nestjs/swagger';
import { DealerLinkStatus } from '@prisma/client';

import { OWED_BY, type OwedBy } from '../../dealer';

export class DealerAccountResponse {
  @ApiProperty({ format: 'uuid' }) readonly linkId!: string;
  @ApiProperty({ example: 'আল-আমিন ফিড হাউস' }) readonly dealerName!: string;
  @ApiProperty({ type: String, nullable: true }) readonly district!: string | null;
  @ApiProperty({ type: String, nullable: true }) readonly upazila!: string | null;
  @ApiProperty({ enum: DealerLinkStatus, description: 'REVOKED: no longer shared with; the account stays' })
  readonly status!: DealerLinkStatus;
  @ApiProperty({ type: String, nullable: true }) readonly linkedAt!: string | null;
  @ApiProperty({
    type: String,
    nullable: true,
    example: '5000.00',
    description: 'What the farm owes, below zero what the dealer owes. Null without dealer_account.view',
  })
  readonly balance!: string | null;
  @ApiProperty({ enum: OWED_BY, nullable: true }) readonly owedBy!: OwedBy | null;
}
