import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { ScheduleItemType, TaskStatus } from '@prisma/client';
import { IsIn, IsISO8601, IsString, IsUUID, Length, Matches } from 'class-validator';

import { PaginationQuery } from '../../../common/dto/pagination.dto';
import { IsLocalDate } from '../../../common/validation/is-local-date';
import { IsOptionalNotNull } from '../../../common/validation/is-optional-not-null';

export const DUE = ['TODAY', 'OVERDUE', 'WEEK'] as const;
export type Due = (typeof DUE)[number];
const STATUSES = Object.values(TaskStatus);

export class ListTasksQuery extends PaginationQuery {
  @ApiPropertyOptional({ format: 'uuid', description: 'All farms of the member without it' })
  @IsOptionalNotNull()
  @IsUUID('all')
  readonly farmId?: string;

  @ApiPropertyOptional({
    enum: DUE,
    description: 'TODAY and WEEK (today and 6 more days) hold finished tasks too; OVERDUE only open ones',
  })
  @IsOptionalNotNull()
  @IsIn(DUE)
  readonly due?: Due;

  @ApiPropertyOptional({ example: '2026-12-01', description: 'Due from this day; not together with `due`' })
  @IsOptionalNotNull()
  @IsLocalDate()
  readonly from?: string;

  @ApiPropertyOptional({ example: '2026-12-31' })
  @IsOptionalNotNull()
  @IsLocalDate()
  readonly to?: string;

  @ApiPropertyOptional({ enum: TaskStatus })
  @IsOptionalNotNull()
  @IsIn(STATUSES)
  readonly status?: TaskStatus;
}

class OnDeviceDto {
  @ApiPropertyOptional({ example: '2026-12-24T04:02:11Z', description: 'When it was done on the device' })
  @IsOptionalNotNull()
  @IsISO8601({ strict: true })
  @Matches(/T.*(Z|[+-]\d{2}:\d{2})$/)
  readonly clientCreatedAt?: string;
}

export class CompleteTaskDto extends OnDeviceDto {
  @ApiPropertyOptional({
    format: 'uuid',
    description: 'What was given. Required for a vaccination or treatment, not allowed for other tasks',
  })
  @IsOptionalNotNull()
  @IsUUID('all')
  readonly healthEventId?: string;
}

class ReasonDto extends OnDeviceDto {
  @ApiProperty({ example: 'হালকা ঠান্ডা থাকায় পিছানো' })
  @IsString()
  @Length(1, 1000)
  @Matches(/\S/)
  readonly reason!: string;
}

export class RescheduleTaskDto extends ReasonDto {
  @ApiProperty({ example: '2026-12-11', description: 'Today or later' })
  @IsLocalDate()
  readonly newDueDate!: string;
}

export class SkipTaskDto extends ReasonDto {}

export class RescheduleImpactQuery {
  @ApiProperty({ example: '2026-12-11' })
  @IsLocalDate()
  readonly newDueDate!: string;
}

const text = (example: string, description?: string) => ({
  type: String,
  nullable: true,
  example,
  ...(description ? { description } : {}),
});

export class TaskResponse {
  @ApiProperty({ format: 'uuid' }) readonly id!: string;
  @ApiProperty({ format: 'uuid' }) readonly batchId!: string;
  @ApiProperty({ example: 'GUMBORO', description: 'Code of the item in the template' })
  readonly itemKey!: string;
  @ApiProperty({ example: 10, description: 'Age of the batch in the template' }) readonly day!: number;
  @ApiProperty({ enum: ScheduleItemType }) readonly kind!: ScheduleItemType;
  @ApiProperty({ example: 'গামবোরো টিকা' }) readonly nameBn!: string;
  @ApiProperty({ example: 'Gumboro vaccination' }) readonly nameEn!: string;
  @ApiProperty(text('Booster timing per breed program')) readonly note!: string | null;
  @ApiProperty({ example: '2026-12-11', description: 'Overdue from the day after, while PENDING' })
  readonly dueDate!: string;
  @ApiProperty(text('2026-12-15', 'Last suitable day of the template')) readonly dueUntil!: string | null;
  @ApiProperty({ example: '2026-12-11', description: 'Calculated from the template; not moved by hand' })
  readonly plannedDate!: string;
  @ApiProperty({ enum: TaskStatus }) readonly status!: TaskStatus;
  @ApiProperty({ type: String, nullable: true, description: 'Done or skipped' })
  readonly doneAt!: string | null;
  @ApiProperty({ type: String, format: 'uuid', nullable: true }) readonly doneBy!: string | null;
  @ApiProperty({ type: String, format: 'uuid', nullable: true }) readonly healthEventId!: string | null;
  @ApiProperty({ type: String, nullable: true }) readonly skipReason!: string | null;
  @ApiProperty({ type: String, nullable: true }) readonly rescheduleReason!: string | null;
  @ApiProperty({ type: String, nullable: true }) readonly rescheduledAt!: string | null;
  @ApiProperty({ type: String, format: 'uuid', nullable: true }) readonly rescheduledBy!: string | null;
  @ApiProperty({ example: 1 }) readonly version!: number;
}

/** With what changes from day to day, and where the batch is. */
export class TaskDetailResponse extends TaskResponse {
  @ApiProperty({ description: 'Open, of a running batch, and due before today' }) readonly overdue!: boolean;
  @ApiProperty({ format: 'uuid' }) readonly farmId!: string;
  @ApiProperty({ format: 'uuid' }) readonly unitId!: string;
  @ApiProperty({ example: 'BR-2612-01' }) readonly batchCode!: string;
  @ApiProperty({ type: String, nullable: true }) readonly batchName!: string | null;
}

export class TaskMoveResponse {
  @ApiProperty({ format: 'uuid' }) readonly taskId!: string;
  @ApiProperty() readonly nameBn!: string;
  @ApiProperty() readonly nameEn!: string;
  @ApiProperty({ example: '2026-12-11' }) readonly from!: string;
  @ApiProperty({ example: '2026-12-13' }) readonly to!: string;
}

export class RescheduleImpactResponse {
  @ApiProperty({ type: [TaskMoveResponse], description: 'The task first, then the ones that follow it' })
  readonly moves!: readonly TaskMoveResponse[];
}

export class RescheduledTaskResponse extends TaskDetailResponse {
  @ApiProperty({ type: [TaskMoveResponse] }) readonly moves!: readonly TaskMoveResponse[];
}
