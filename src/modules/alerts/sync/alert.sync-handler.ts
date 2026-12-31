import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';

import { type RequestContext } from '../../../common/auth';
import { validateDto } from '../../../common/validation/validate-dto';
import { DomainError } from '../../../shared/errors/domain-error';
import { CLOCK, type Clock } from '../../../shared/time/clock';
import { omit, type Payload, type Saved, SyncRegistryService } from '../../sync';
import { AcknowledgeAlertDto, ResolveAlertDto, SnoozeAlertDto, TickChecklistDto } from '../dto/alert.dto';
import { AlertsRepository } from '../repositories/alerts.repository';
import { AlertsService, alertView, audienceOf } from '../services/alerts.service';

/** A phone starts with what is open and what was resolved in the last month. */
const KEEP_RESOLVED_MS = 30 * 24 * 60 * 60 * 1000;

/** Alerts in the sync (SyncProtocol §3): made by the server, worked on by the devices (FR-ALT-12). */
@Injectable()
export class AlertSyncHandler implements OnModuleInit {
  constructor(
    private readonly registry: SyncRegistryService,
    private readonly alerts: AlertsService,
    private readonly rows: AlertsRepository,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  onModuleInit(): void {
    this.registry.registerHandler({
      entity: 'alert',
      table: 'alert',
      assertVisible: (ctx, id) => this.alerts.assertVisible(ctx, id),
      // Which role may do which action is checked by the service.
      action: { capability: 'alert.handle', save: (ctx, id, payload) => this.act(ctx, id, payload) },
    });
    this.registry.registerFeed({
      entity: 'alert',
      capability: 'alert.view',
      changes: async (tx, ctx, range) => {
        const since = new Date(this.clock.now().getTime() - KEEP_RESOLVED_MS);
        const rows = await this.rows.changes(tx, range, audienceOf(ctx), since);
        return rows.map((a) => ({ id: a.id, seq: a.syncSeq, version: a.version, row: alertView(a) }));
      },
    });
  }

  private act(ctx: RequestContext, id: string, payload: Payload): Promise<Saved> {
    const rest = omit(payload, ['action']);
    switch (payload['action']) {
      case 'ACK':
        return this.alerts.acknowledge(ctx, id, validateDto(AcknowledgeAlertDto, rest));
      case 'SNOOZE':
        return this.alerts.snooze(ctx, id, validateDto(SnoozeAlertDto, rest));
      case 'RESOLVE':
        return this.alerts.resolve(ctx, id, validateDto(ResolveAlertDto, rest));
      case 'CHECK':
        return this.alerts.tick(ctx, id, validateDto(TickChecklistDto, rest));
      default:
        throw new DomainError('VALIDATION_FAILED', [{ field: 'action', issue: 'notSupported' }]);
    }
  }
}
