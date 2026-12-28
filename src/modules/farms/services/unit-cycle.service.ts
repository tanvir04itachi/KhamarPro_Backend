import { Injectable } from '@nestjs/common';

import { type RequestContext } from '../../../common/auth';
import { type TxClient } from '../../../infrastructure/prisma';
import { DomainError } from '../../../shared/errors/domain-error';
import { uuid7 } from '../../../shared/ids/uuid7';
import { dhakaDate } from '../../../shared/money';
import { canStartCycle } from '../domain/unit-status.rules';
import { FarmsRepository } from '../repositories/farms.repository';
import { type UnitRow, UnitsRepository } from '../repositories/units.repository';

/** Ties the unit status to its batches (FR-FRM-05, FR-BAT-05). Runs in the caller's transaction. */
@Injectable()
export class UnitCycleService {
  constructor(
    private readonly farms: FarmsRepository,
    private readonly units: UnitsRepository,
  ) {}

  /** Locks a live unit of a live farm, so no other batch, farm delete or status change overlaps. */
  async lock(
    tx: TxClient,
    tenantId: string,
    place: { readonly farmId: string; readonly unitId: string },
  ): Promise<UnitRow | null> {
    if (!(await this.farms.lock(tx, tenantId, place.farmId))) return null;
    const unit = await this.units.getForUpdate(tx, tenantId, place.unitId);
    return unit?.farmId === place.farmId ? unit : null;
  }

  /** The locked unit goes ACTIVE for a new batch, unless another batch already runs in it. */
  async start(tx: TxClient, ctx: RequestContext, unit: UnitRow, note: string, now: Date): Promise<void> {
    if (!canStartCycle(unit.status)) {
      throw new DomainError('VALIDATION_FAILED', [
        { field: 'unitId', issue: 'unitNotReady', status: unit.status },
      ]);
    }
    if (unit.status !== 'ACTIVE') await this.change(tx, ctx, unit, 'ACTIVE', note, now);
  }

  /** After a batch closed: without another running batch the unit goes to cleaning (W-10). */
  async endIfIdle(
    tx: TxClient,
    ctx: RequestContext,
    unitId: string,
    note: string,
    now: Date,
    running: () => Promise<readonly string[]>,
  ): Promise<void> {
    const unit = ctx.tenantId ? await this.units.getForUpdate(tx, ctx.tenantId, unitId) : null;
    // Asked under the unit lock, so two batches closing together see each other.
    if (unit?.status === 'ACTIVE' && (await running()).length === 0) {
      await this.change(tx, ctx, unit, 'CLEANING', note, now);
    }
  }

  private async change(
    tx: TxClient,
    ctx: RequestContext,
    unit: UnitRow,
    to: 'ACTIVE' | 'CLEANING',
    note: string,
    now: Date,
  ): Promise<void> {
    if (!ctx.tenantId) throw new DomainError('NOT_FOUND');
    await this.units.setStatus(tx, {
      logId: uuid7(now.getTime()),
      tenantId: ctx.tenantId,
      unitId: unit.id,
      from: unit.status,
      to,
      note,
      changedBy: ctx.userId,
      changedAt: now,
      // A DATE column: midnight UTC of the Dhaka day.
      lastCycleEnd: to === 'CLEANING' ? new Date(`${dhakaDate(now).toString()}T00:00:00Z`) : null,
    });
  }
}
