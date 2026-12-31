import { Injectable } from '@nestjs/common';
import { type NotificationChannel, type NotificationStatus, Prisma } from '@prisma/client';
import { isUUID } from 'class-validator';

import { type TxClient } from '../../../infrastructure/prisma';
import { type NoticeReason } from '../../../jobs/queue-names';
import { DomainError } from '../../../shared/errors/domain-error';
import { type CursorPosition } from '../../../shared/pagination/cursor';
import { type MessageParams, type Notice } from '../domain/templates';

export interface NewNotification {
  readonly id: string;
  readonly tenantId: string;
  readonly userId: string;
  readonly alertId: string;
  readonly reason: NoticeReason;
  readonly channel: NotificationChannel;
  readonly status: NotificationStatus;
  readonly params: MessageParams;
  readonly sentAt: Date | null;
  readonly createdAt: Date;
}

const WITH_ALERT = {
  alert: { select: { type: true, severity: true, farmId: true, batchId: true } },
} satisfies Prisma.NotificationInclude;
type Stored = Prisma.NotificationGetPayload<{ include: typeof WITH_ALERT }>;

export type NotificationRow = Omit<Stored, 'params' | 'reason'> & { readonly notice: Notice };

// params and reason are written by this module only.
function toRow({ params, reason, ...n }: Stored): NotificationRow {
  const { type, severity } = n.alert;
  const notice = { ...(params as unknown as MessageParams), type, severity, reason: reason as NoticeReason };
  return { ...n, notice };
}

/** Keyset condition for `ORDER BY created_at DESC, id DESC`. The cursor is client input. */
function olderThan(after: CursorPosition): Prisma.NotificationWhereInput {
  const createdAt = new Date(after.key);
  if (Number.isNaN(createdAt.getTime()) || !isUUID(after.id)) {
    throw new DomainError('VALIDATION_FAILED', [{ field: 'cursor', issue: 'invalid' }]);
  }
  return { OR: [{ createdAt: { lt: createdAt } }, { createdAt, id: { lt: after.id } }] };
}

/** notification access. Runs in the caller's RLS context. */
@Injectable()
export class NotificationsRepository {
  /** Returns the ids of those that were not there yet. */
  async add(db: TxClient, rows: readonly NewNotification[]): Promise<Set<string>> {
    const added = await db.notification.createManyAndReturn({
      data: rows.map((r) => ({ ...r, params: r.params as unknown as Prisma.InputJsonObject })),
      skipDuplicates: true,
      select: { id: true },
    });
    return new Set(added.map((r) => r.id));
  }

  async find(db: TxClient, tenantId: string, id: string): Promise<NotificationRow | null> {
    const row = await db.notification.findFirst({ where: { tenantId, id }, include: WITH_ALERT });
    return row && toRow(row);
  }

  async lock(db: TxClient, tenantId: string, id: string): Promise<void> {
    await db.$queryRaw`
      SELECT 1 FROM notification WHERE tenant_id = ${tenantId}::uuid AND id = ${id}::uuid FOR UPDATE`;
  }

  async update(db: TxClient, id: string, data: Prisma.NotificationUncheckedUpdateInput): Promise<void> {
    await db.notification.update({ where: { id }, data });
  }

  /** The list in the app, newest first. Returns one row more than `limit`. */
  async page(
    db: TxClient,
    who: { readonly tenantId: string; readonly userId: string; readonly alert: Prisma.AlertWhereInput },
    unreadOnly: boolean,
    limit: number,
    after: CursorPosition | null,
  ): Promise<NotificationRow[]> {
    const rows = await db.notification.findMany({
      where: {
        AND: [this.inApp(who), unreadOnly ? { readAt: null } : {}, after ? olderThan(after) : {}],
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: limit + 1,
      include: WITH_ALERT,
    });
    return rows.map(toRow);
  }

  /** `ids` null: all of them. */
  async markRead(
    db: TxClient,
    who: { readonly tenantId: string; readonly userId: string },
    ids: readonly string[] | null,
    readAt: Date,
  ): Promise<void> {
    const { tenantId, userId } = who;
    await db.notification.updateMany({
      where: { tenantId, userId, channel: 'IN_APP', readAt: null, ...(ids ? { id: { in: [...ids] } } : {}) },
      data: { readAt },
    });
  }

  async unread(
    db: TxClient,
    who: { readonly tenantId: string; readonly userId: string; readonly alert: Prisma.AlertWhereInput },
  ): Promise<number> {
    return db.notification.count({ where: { ...this.inApp(who), readAt: null } });
  }

  async countSms(
    db: TxClient,
    tenantId: string,
    from: Date,
    to: Date,
  ): Promise<ReadonlyMap<NotificationStatus, number>> {
    const groups = await db.notification.groupBy({
      by: ['status'],
      where: { tenantId, channel: 'SMS', createdAt: { gte: from, lt: to } },
      _count: true,
    });
    return new Map(groups.map((g) => [g.status, g._count]));
  }

  /** As SYSTEM. Returns how many. */
  async deleteBefore(db: TxClient, before: Date, limit: number): Promise<number> {
    return db.$executeRaw`
      DELETE FROM notification WHERE id IN (
        SELECT id FROM notification WHERE created_at < ${before} ORDER BY created_at LIMIT ${limit})`;
  }

  private inApp({
    tenantId,
    userId,
    alert,
  }: {
    readonly tenantId: string;
    readonly userId: string;
    readonly alert: Prisma.AlertWhereInput;
  }): Prisma.NotificationWhereInput {
    return { tenantId, userId, channel: 'IN_APP', alert };
  }
}
