import { Injectable } from '@nestjs/common';
import { type Prisma } from '@prisma/client';

import { type TxClient } from '../../../infrastructure/prisma';
import { uuid7 } from '../../../shared/ids/uuid7';
import { type Preferences } from '../domain/preferences';

/** notification_pref access: one row per person and tenant. Runs in the caller's RLS context. */
@Injectable()
export class PreferencesRepository {
  /** People without a row are not in the result. */
  async of(
    db: TxClient,
    tenantId: string,
    userIds: readonly string[],
  ): Promise<ReadonlyMap<string, Preferences>> {
    const rows = await db.notificationPref.findMany({
      where: { tenantId, userId: { in: [...userIds] } },
      select: { userId: true, push: true, sms: true, types: true },
    });
    // `types` is written by `save` only.
    return new Map(
      rows.map(({ userId, types, ...p }) => [userId, { ...p, types: types as Preferences['types'] }]),
    );
  }

  async save(db: TxClient, tenantId: string, userId: string, p: Preferences, now: Date): Promise<void> {
    const values = { push: p.push, sms: p.sms, types: p.types as Prisma.InputJsonObject };
    await db.notificationPref.upsert({
      where: { tenantId_userId: { tenantId, userId } },
      create: { id: uuid7(now.getTime()), tenantId, userId, ...values },
      update: values,
    });
  }
}
