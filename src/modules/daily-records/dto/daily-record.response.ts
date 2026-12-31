import { ApiProperty } from '@nestjs/swagger';
import { EntrySource, LateApprovalStatus, MediaStatus } from '@prisma/client';

const nullable = { type: String, nullable: true } as const;

export class PersonResponse {
  @ApiProperty({ format: 'uuid' }) readonly id!: string;
  @ApiProperty(nullable) readonly name!: string | null;
}

export class FeedLineResponse {
  @ApiProperty({ ...nullable, format: 'uuid' }) readonly itemId!: string | null;
  @ApiProperty(nullable) readonly feedName!: string | null;
  @ApiProperty({ example: '2.500' }) readonly qty!: string;
  @ApiProperty({ example: 'BAG' }) readonly qtyUnit!: string;
  @ApiProperty({ ...nullable, example: '25.000' }) readonly kgPerUnit!: string | null;
  @ApiProperty({ example: '62.500' }) readonly kg!: string;
}

export class PhotoResponse {
  @ApiProperty({ format: 'uuid', description: 'Read it with GET /media/{mediaId}' })
  readonly mediaId!: string;
  @ApiProperty({ enum: MediaStatus, description: 'UPLOADING also when nothing arrived yet' })
  readonly status!: MediaStatus;
}

export class CauseCountResponse {
  @ApiProperty({ format: 'uuid' }) readonly causeId!: string;
  @ApiProperty() readonly count!: number;
  @ApiProperty({ type: [PhotoResponse] }) readonly photos!: readonly PhotoResponse[];
}

export class DailyEntryResponse {
  @ApiProperty({ format: 'uuid' }) readonly id!: string;
  @ApiProperty({ format: 'uuid' }) readonly batchId!: string;
  @ApiProperty({ format: 'date' }) readonly recordDate!: string;
  @ApiProperty() readonly mortality!: number;
  @ApiProperty() readonly culls!: number;
  @ApiProperty({ type: [CauseCountResponse] }) readonly mortalityDetails!: readonly CauseCountResponse[];
  @ApiProperty({ type: [FeedLineResponse] }) readonly feed!: readonly FeedLineResponse[];
  @ApiProperty({ example: '62.500' }) readonly feedKg!: string;
  @ApiProperty(nullable) readonly waterL!: string | null;
  @ApiProperty(nullable) readonly tempC!: string | null;
  @ApiProperty(nullable) readonly humidityPct!: string | null;
  @ApiProperty({ type: [String] }) readonly tasksDone!: readonly string[];
  @ApiProperty(nullable) readonly notes!: string | null;
  @ApiProperty({ enum: EntrySource }) readonly source!: EntrySource;
  @ApiProperty({ type: PersonResponse }) readonly enteredBy!: PersonResponse;
  @ApiProperty({ description: 'Written after its day (FR-DLY-07)' }) readonly isLate!: boolean;
  @ApiProperty(nullable) readonly lateReason!: string | null;
  @ApiProperty({
    enum: LateApprovalStatus,
    nullable: true,
    description: 'null: no approval needed. PENDING and REJECTED entries do not count.',
  })
  readonly lateApprovalStatus!: LateApprovalStatus | null;
  @ApiProperty({ ...nullable, description: 'Why more feed was recorded than was in stock (BR-03)' })
  readonly negativeStockReason!: string | null;
  @ApiProperty(nullable) readonly clientCreatedAt!: string | null;
  @ApiProperty({ example: 1 }) readonly version!: number;
  @ApiProperty() readonly createdAt!: string;
  @ApiProperty() readonly updatedAt!: string;
}

/** After a write: the entry with what it did to the batch and the day. */
export class SavedDailyEntryResponse extends DailyEntryResponse {
  @ApiProperty({ example: 953 }) readonly populationAfter!: number;
  @ApiProperty({ description: 'Several devices wrote on this day: check it' })
  readonly conflictFlag!: boolean;
  @ApiProperty({ description: 'Feed of this entry is still missing in the stock' })
  readonly negativeStock!: boolean;
  @ApiProperty({ description: 'More animals died on this day than the threshold of the alert allows' })
  readonly mortalityHigh!: boolean;
}

export class RevisionResponse {
  @ApiProperty({
    type: 'object',
    additionalProperties: true,
    example: { mortality: { from: 3, to: 2 } },
  })
  readonly changes!: unknown;
  @ApiProperty(nullable) readonly reason!: string | null;
  @ApiProperty({ type: PersonResponse }) readonly changedBy!: PersonResponse;
  @ApiProperty() readonly changedAt!: string;
}

export class DailyEntryDetailResponse extends DailyEntryResponse {
  @ApiProperty({ type: [RevisionResponse], description: 'Oldest first' })
  readonly revisions!: readonly RevisionResponse[];
}

export class DayResponse {
  @ApiProperty({ format: 'date' }) readonly recordDate!: string;
  @ApiProperty() readonly mortality!: number;
  @ApiProperty() readonly culls!: number;
  @ApiProperty({ example: '62.500' }) readonly feedKg!: string;
  @ApiProperty(nullable) readonly waterL!: string | null;
  @ApiProperty(nullable) readonly tempC!: string | null;
  @ApiProperty(nullable) readonly humidityPct!: string | null;
  @ApiProperty({ type: [String] }) readonly tasksDone!: readonly string[];
  @ApiProperty(nullable) readonly notes!: string | null;
  @ApiProperty({ description: 'Entries that count' }) readonly entryCount!: number;
  @ApiProperty() readonly conflictFlag!: boolean;
  @ApiProperty({ type: [DailyEntryResponse], description: 'Pending and rejected ones too' })
  readonly entries!: readonly DailyEntryResponse[];
}

export class PreviousDayResponse {
  @ApiProperty() readonly mortality!: number;
  @ApiProperty() readonly culls!: number;
  @ApiProperty({ type: [FeedLineResponse] }) readonly feed!: readonly FeedLineResponse[];
  @ApiProperty() readonly feedKg!: string;
  @ApiProperty(nullable) readonly waterL!: string | null;
  @ApiProperty(nullable) readonly tempC!: string | null;
  @ApiProperty(nullable) readonly humidityPct!: string | null;
}

export class DayTargetResponse {
  @ApiProperty({ ...nullable, example: '99.286' }) readonly feedGPerUnit!: string | null;
  @ApiProperty({ ...nullable, example: '94.619', description: 'For the current population' })
  readonly feedKg!: string | null;
  @ApiProperty({ ...nullable, example: '0.749' }) readonly avgWeightKg!: string | null;
}

export class PrefillResponse {
  @ApiProperty({ format: 'date' }) readonly recordDate!: string;
  @ApiProperty() readonly ageDays!: number;
  @ApiProperty() readonly population!: number;
  @ApiProperty({ description: 'Entries already made for this day' }) readonly entryCount!: number;
  @ApiProperty() readonly isLate!: boolean;
  @ApiProperty({ description: 'A reason is required, and a worker needs approval (BR-05)' })
  readonly needsApproval!: boolean;
  @ApiProperty({ type: PreviousDayResponse, nullable: true, description: 'The day before; null if empty' })
  readonly yesterday!: PreviousDayResponse | null;
  @ApiProperty({ type: DayTargetResponse }) readonly target!: DayTargetResponse;
}
