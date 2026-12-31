import { Inject, Injectable } from '@nestjs/common';
import { type Capability } from '@khamarpro/shared';

import { assertCanSeePlace, type RequestContext, toDbContext } from '../../../common/auth';
import { TenantPrismaService, type TxClient } from '../../../infrastructure/prisma';
import { DomainError } from '../../../shared/errors/domain-error';
import { dhakaDate, LocalDate } from '../../../shared/money';
import { decodeCursor, type Page, pageLimit, toPage } from '../../../shared/pagination/cursor';
import { CLOCK, type Clock } from '../../../shared/time/clock';
import { BatchLedgerService, type BatchRow, batchScopeOf, writtenAt, writtenOn } from '../../batches';
import { assertCompletes, needsRecord } from '../domain/health-event.rules';
import { assertNewDueDate, movesOf, type TaskMove } from '../domain/schedule.rules';
import {
  type CompleteTaskDto,
  type ListTasksQuery,
  type RescheduledTaskResponse,
  type RescheduleImpactResponse,
  type RescheduleTaskDto,
  type SkipTaskDto,
  type TaskDetailResponse,
  type TaskMoveResponse,
  type TaskResponse,
} from '../dto/schedule-task.dto';
import { HealthEventsRepository } from '../repositories/health-events.repository';
import { ScheduleTasksRepository, type TaskRow } from '../repositories/schedule-tasks.repository';
import { SchedulePlanService } from './schedule-plan.service';

const invalid = (field: string, issue: string): DomainError =>
  new DomainError('VALIDATION_FAILED', [{ field, issue }]);

const deviceTime = (value: string | undefined): Date | null => (value === undefined ? null : new Date(value));

/** The schedule of a batch and the task lists (FR-HLT-02, -04, -05; wireframes M-20, M-54, M-55, M-57, W-30). */
@Injectable()
export class ScheduleTasksService {
  constructor(
    private readonly db: TenantPrismaService,
    private readonly tasks: ScheduleTasksRepository,
    private readonly events: HealthEventsRepository,
    private readonly plan: SchedulePlanService,
    private readonly ledger: BatchLedgerService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async ofBatch(ctx: RequestContext, batchId: string): Promise<TaskDetailResponse[]> {
    const tenantId = this.tenant(ctx);
    const today = dhakaDate(this.clock.now());
    return this.db.run(toDbContext(ctx), async (tx) => {
      await this.ledger.find(tx, tenantId, batchId);
      return (await this.tasks.ofBatch(tx, tenantId, batchId)).map((t) => taskDetailView(t, today));
    });
  }

  /** The tasks of the running batches the member may see. */
  async list(ctx: RequestContext, query: ListTasksQuery): Promise<Page<TaskDetailResponse>> {
    const tenantId = this.tenant(ctx);
    const today = dhakaDate(this.clock.now());
    const limit = pageLimit(query.limit);
    const after = query.cursor ? decodeCursor(query.cursor) : null;
    const filter = {
      tenantId,
      scope: batchScopeOf(ctx.farmAccess, query.farmId?.toLowerCase()),
      ...period(query, today),
    };
    return this.db.run(toDbContext(ctx), async (tx) => {
      const rows = await this.tasks.page(tx, filter, limit, after);
      const page = toPage(rows, limit, (t) => ({ key: t.dueDate, id: t.id }));
      return { ...page, items: page.items.map((t) => taskDetailView(t, today)) };
    });
  }

  /** Done. A vaccination or treatment names the record of what was given (FR-HLT-04). */
  async complete(ctx: RequestContext, taskId: string, dto: CompleteTaskDto): Promise<TaskDetailResponse> {
    this.require(ctx, 'health.administer');
    const eventId = dto.healthEventId?.toLowerCase();
    return this.change(ctx, taskId, async (tx, tenantId, batch, task, now) => {
      if (task.status === 'DONE' && (eventId === undefined || eventId === task.healthEventId)) return task;
      assertOpenTask(task);
      this.ledger.assertRecordable(batch, now);
      if (!needsRecord(task.kind)) {
        if (eventId !== undefined) throw invalid('healthEventId', 'notForThisTask');
      } else {
        if (eventId === undefined) throw invalid('healthEventId', 'required');
        const event = await this.events.find(tx, tenantId, eventId);
        if (event?.batchId !== batch.id) throw invalid('healthEventId', 'notFound');
        if (event.cancelledAt) throw invalid('healthEventId', 'cancelled');
        if (event.scheduleTaskId) throw invalid('healthEventId', 'taken');
        assertCompletes(task.kind, event.data.type, 'healthEventId');
      }
      const done = await this.tasks.finish(tx, taskId, {
        status: 'DONE',
        doneAt: writtenAt(deviceTime(dto.clientCreatedAt), now),
        doneBy: ctx.userId,
        ...(eventId === undefined ? {} : { healthEventId: eventId }),
      });
      await this.plan.extend(tx, tenantId, batch, now);
      return done;
    });
  }

  /** Not needed, with the reason. */
  async skip(ctx: RequestContext, taskId: string, dto: SkipTaskDto): Promise<TaskDetailResponse> {
    this.require(ctx, 'health.prescribe');
    return this.change(ctx, taskId, async (tx, tenantId, batch, task, now) => {
      if (task.status === 'SKIPPED' && task.skipReason === dto.reason) return task;
      assertOpenTask(task);
      assertRuns(batch);
      const skipped = await this.tasks.finish(tx, taskId, {
        status: 'SKIPPED',
        doneAt: writtenAt(deviceTime(dto.clientCreatedAt), now),
        doneBy: ctx.userId,
        skipReason: dto.reason,
      });
      await this.plan.extend(tx, tenantId, batch, now);
      return skipped;
    });
  }

  /** What `reschedule` to this date would move, before it is confirmed (M-57). */
  async impact(ctx: RequestContext, taskId: string, newDueDate: string): Promise<RescheduleImpactResponse> {
    const tenantId = this.tenant(ctx);
    const to = LocalDate.parse(newDueDate);
    assertNewDueDate(to, dhakaDate(this.clock.now()));
    return this.db.run(toDbContext(ctx), async (tx) => {
      const task = await this.visible(tx, ctx, tenantId, taskId);
      assertOpenTask(task);
      const open = await this.tasks.ofBatch(tx, tenantId, task.batchId, 'PENDING');
      return { moves: movesView(movesOf(task, open, to), open) };
    });
  }

  async reschedule(
    ctx: RequestContext,
    taskId: string,
    dto: RescheduleTaskDto,
  ): Promise<RescheduledTaskResponse> {
    this.require(ctx, 'health.prescribe');
    const to = LocalDate.parse(dto.newDueDate);
    let moves: TaskMoveResponse[] = [];
    const task = await this.change(ctx, taskId, async (tx, tenantId, batch, before, now) => {
      if (before.dueDate === to.toString() && before.rescheduleReason === dto.reason) return before;
      assertOpenTask(before);
      assertRuns(batch);
      const onDevice = deviceTime(dto.clientCreatedAt);
      assertNewDueDate(to, writtenOn(onDevice, now));
      const open = await this.tasks.ofBatch(tx, tenantId, batch.id, 'PENDING');
      const planned = movesOf(before, open, to);
      moves = movesView(planned, open);
      await this.tasks.move(tx, planned, {
        rescheduleReason: dto.reason,
        rescheduledAt: writtenAt(onDevice, now),
        rescheduledBy: ctx.userId,
      });
      await this.plan.extend(tx, tenantId, batch, now);
      return this.visible(tx, ctx, tenantId, taskId);
    });
    return { ...task, moves };
  }

  /** For the sync: 404 unless the member may see the task. */
  async assertVisible(ctx: RequestContext, taskId: string): Promise<void> {
    const tenantId = this.tenant(ctx);
    await this.db.run(toDbContext(ctx), (tx) => this.visible(tx, ctx, tenantId, taskId));
  }

  /** Reads the task again under the lock of its batch, so that two phones cannot both finish it. */
  private async change(
    ctx: RequestContext,
    taskId: string,
    act: (tx: TxClient, tenantId: string, batch: BatchRow, task: TaskRow, now: Date) => Promise<TaskRow>,
  ): Promise<TaskDetailResponse> {
    const tenantId = this.tenant(ctx);
    const now = this.clock.now();
    return this.db.run(toDbContext(ctx), async (tx) => {
      const { batchId } = await this.visible(tx, ctx, tenantId, taskId);
      const batch = await this.ledger.lock(tx, tenantId, batchId);
      const task = await this.visible(tx, ctx, tenantId, taskId);
      const changed = await act(tx, tenantId, batch, task, now);
      await this.ledger.requestAlerts(tx, tenantId, batchId);
      return taskDetailView(changed, dhakaDate(now));
    });
  }

  private async visible(
    tx: TxClient,
    ctx: RequestContext,
    tenantId: string,
    taskId: string,
  ): Promise<TaskRow> {
    const task = await this.tasks.find(tx, tenantId, taskId);
    assertCanSeePlace(ctx.farmAccess, task && task.batch);
    if (!task) throw new DomainError('NOT_FOUND');
    return task;
  }

  /** The sync has one permission for all actions on a task; REST has checked it already. */
  private require(ctx: RequestContext, capability: Capability): void {
    if (!ctx.capabilities.has(capability)) {
      throw new DomainError('FORBIDDEN_ROLE', [{ field: 'action', issue: 'capability', capability }]);
    }
  }

  private tenant(ctx: RequestContext): string {
    if (!ctx.tenantId)
      throw new DomainError('VALIDATION_FAILED', [{ field: 'X-Tenant-Id', issue: 'required' }]);
    return ctx.tenantId;
  }
}

/** Finished tasks are final; a cancelled health record opens its task again. */
export function assertOpenTask(task: TaskRow, field = 'status'): void {
  if (task.status !== 'PENDING')
    throw invalid(field, task.status === 'DONE' ? 'alreadyDone' : 'alreadySkipped');
}

function assertRuns(batch: BatchRow): void {
  if (batch.status !== 'ACTIVE') throw new DomainError('BATCH_CLOSED');
}

const WEEK_DAYS = 7;

function period(
  query: ListTasksQuery,
  today: LocalDate,
): {
  readonly from: string | undefined;
  readonly to: string | undefined;
  readonly status: ListTasksQuery['status'];
} {
  const { due, from, to, status } = query;
  if (due === undefined) {
    if (from !== undefined && to !== undefined && from > to) throw invalid('to', 'beforeFrom');
    return { from, to, status };
  }
  if (from !== undefined || to !== undefined) throw invalid('due', 'notWithFromTo');
  const day = today.toString();
  if (due === 'TODAY') return { from: day, to: day, status };
  if (due === 'WEEK') return { from: day, to: today.addDays(WEEK_DAYS - 1).toString(), status };
  if (status !== undefined && status !== 'PENDING') throw invalid('status', 'notOverdue');
  return { from: undefined, to: today.addDays(-1).toString(), status: 'PENDING' };
}

export function taskView(t: TaskRow): TaskResponse {
  const { batch: _batch, doneAt, rescheduledAt, ...row } = t;
  return {
    ...row,
    doneAt: doneAt?.toISOString() ?? null,
    rescheduledAt: rescheduledAt?.toISOString() ?? null,
  };
}

export function taskDetailView(t: TaskRow, today: LocalDate): TaskDetailResponse {
  const { farmId, unitId, code, name, status } = t.batch;
  return {
    ...taskView(t),
    overdue: t.status === 'PENDING' && status === 'ACTIVE' && t.dueDate < today.toString(),
    farmId,
    unitId,
    batchCode: code,
    batchName: name,
  };
}

function movesView(moves: readonly TaskMove[], tasks: readonly TaskRow[]): TaskMoveResponse[] {
  const names = new Map(tasks.map((t) => [t.id, t]));
  return moves.map(({ id, from, to }) => ({
    taskId: id,
    nameBn: names.get(id)?.nameBn ?? '',
    nameEn: names.get(id)?.nameEn ?? '',
    from,
    to,
  }));
}
