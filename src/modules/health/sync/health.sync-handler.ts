import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import { isUUID } from 'class-validator';

import { BATCH_SCOPE_PORT, type BatchScopePort, type RequestContext } from '../../../common/auth';
import { validateDto } from '../../../common/validation/validate-dto';
import { DomainError } from '../../../shared/errors/domain-error';
import { CLOCK, type Clock } from '../../../shared/time/clock';
import { onDevicesOf } from '../../batches';
import { FeedStockService } from '../../inventory';
import {
  assertParentPlace,
  idIn,
  omit,
  type Payload,
  type Saved,
  type SaveReview,
  SyncRegistryService,
} from '../../sync';
import { CreateHealthEventDto, type HealthEventDetailResponse } from '../dto/health-event.dto';
import { CompleteTaskDto, RescheduleTaskDto, SkipTaskDto } from '../dto/schedule-task.dto';
import { HealthEventsRepository } from '../repositories/health-events.repository';
import { ScheduleTasksRepository } from '../repositories/schedule-tasks.repository';
import { healthEventView, HealthEventsService, healthEventWarnings } from '../services/health-events.service';
import { ScheduleTasksService, taskView } from '../services/schedule-tasks.service';
import { SymptomPhotosService } from '../services/symptom-photos.service';

/**
 * Health records and tasks in the sync (SyncProtocol §3). Records are only added. Tasks are made by the
 * server; the device sends what was done with one, and the first to finish a task wins.
 */
@Injectable()
export class HealthSyncHandler implements OnModuleInit {
  constructor(
    private readonly registry: SyncRegistryService,
    private readonly events: HealthEventsService,
    private readonly tasks: ScheduleTasksService,
    private readonly eventRows: HealthEventsRepository,
    private readonly taskRows: ScheduleTasksRepository,
    private readonly stock: FeedStockService,
    private readonly photos: SymptomPhotosService,
    @Inject(BATCH_SCOPE_PORT) private readonly batches: BatchScopePort,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  onModuleInit(): void {
    this.registry.registerHandler({
      entity: 'health_event',
      table: 'health_event',
      create: {
        // Which role may write which type is checked by the service.
        capability: 'health.view',
        // The label of the lot and the product come from the server.
        returnsRow: true,
        assertParent: async (ctx, payload) => {
          const place = await this.batches.placeOfBatch(ctx, idIn(payload, 'batchId'));
          assertParentPlace(ctx, 'batchId', place);
          await this.stock.assertArrived(ctx, idsAt(payload, 'itemId'));
        },
        save: (ctx, id, payload) =>
          this.events.create(
            ctx,
            idIn(payload, 'batchId'),
            validateDto(CreateHealthEventDto, { ...omit(payload, ['batchId']), id }),
          ),
      },
      review: reviewEvent,
    });
    this.registry.registerHandler({
      entity: 'schedule_task',
      table: 'schedule_task',
      assertVisible: (ctx, id) => this.tasks.assertVisible(ctx, id),
      // Which role may do which action is checked by the service.
      action: { capability: 'health.view', save: (ctx, id, payload) => this.act(ctx, id, payload) },
    });
    this.registerFeeds();
  }

  private registerFeeds(): void {
    this.registry.registerFeed({
      entity: 'health_event',
      capability: 'health.view',
      changes: async (tx, ctx, range) => {
        const rows = await this.eventRows.changes(
          tx,
          range,
          onDevicesOf(ctx, this.clock.now()),
          ctx.capabilities.has('disease.view'),
        );
        const media = await this.photos.statuses(
          tx,
          range.tenantId,
          rows.map((r) => r.event),
        );
        return rows.map(({ seq, event }) => ({
          id: event.id,
          seq,
          version: event.version,
          row: healthEventView(event, media),
        }));
      },
    });
    this.registry.registerFeed({
      entity: 'schedule_task',
      capability: 'health.view',
      changes: async (tx, ctx, range) => {
        const rows = await this.taskRows.changes(tx, range, onDevicesOf(ctx, this.clock.now()));
        return rows.map(({ seq, task }) => ({
          id: task.id,
          seq,
          version: task.version,
          row: taskView(task),
        }));
      },
    });
  }

  private async act(ctx: RequestContext, id: string, payload: Payload): Promise<Saved> {
    const rest = omit(payload, ['action']);
    switch (payload['action']) {
      case 'COMPLETE': {
        const [eventId] = idsAt(rest, 'healthEventId');
        if (eventId !== undefined && !(await this.events.exists(ctx, eventId))) {
          throw new DomainError('PARENT_MISSING', [{ field: 'healthEventId', issue: 'notFound' }]);
        }
        return this.tasks.complete(ctx, id, validateDto(CompleteTaskDto, rest));
      }
      case 'RESCHEDULE':
        return this.tasks.reschedule(ctx, id, validateDto(RescheduleTaskDto, rest));
      case 'SKIP':
        return this.tasks.skip(ctx, id, validateDto(SkipTaskDto, rest));
      default:
        throw new DomainError('VALIDATION_FAILED', [{ field: 'action', issue: 'notSupported' }]);
    }
  }
}

/** The id in a field, if it is one. What is no id is refused with the other fields. */
function idsAt(payload: Payload, field: string): string[] {
  const id = payload[field];
  return typeof id === 'string' && isUUID(id) ? [id.toLowerCase()] : [];
}

function reviewEvent(saved: Saved): SaveReview {
  return { status: 'APPLIED', warnings: healthEventWarnings(saved as HealthEventDetailResponse) };
}
