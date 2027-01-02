import { Inject, Injectable } from '@nestjs/common';

import { tenantJobDb, TenantPrismaService } from '../../../infrastructure/prisma';
import { CLOCK, type Clock } from '../../../shared/time/clock';
import { type DeviceRow, type PushDevice, SessionsRepository } from '../repositories/sessions.repository';
import { UsersRepository } from '../repositories/users.repository';
import { AUTH_CONTEXT } from './otp.service';

export type { DeviceRow, PushDevice } from '../repositories/sessions.repository';

/**
 * Account lookups and device control for other modules (tenancy, B11). Each call runs in its own
 * transaction: lookups by mobile and device revocation need the auth service context, which only the
 * identity module sets.
 */
@Injectable()
export class AccountsService {
  constructor(
    private readonly db: TenantPrismaService,
    private readonly users: UsersRepository,
    private readonly sessions: SessionsRepository,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  /** The user id registered for a number, if any (access grants need an existing account). */
  async findUserIdByMobile(mobile: string): Promise<string | null> {
    const user = await this.db.run(AUTH_CONTEXT, (tx) => this.users.findByMobile(tx, mobile));
    return user?.id ?? null;
  }

  /** The farm business of the person with this number, the first one if there are more; null without one. */
  async ownedFarmTenant(mobile: string): Promise<string | null> {
    const userId = await this.findUserIdByMobile(mobile);
    if (!userId) return null;
    const tenants = await this.db.run({ ...AUTH_CONTEXT, userId }, (tx) =>
      this.users.activeTenants(tx, userId),
    );
    return tenants.find((t) => t.type === 'FARM' && t.role === 'OWNER')?.id ?? null;
  }

  /** The numbers of the owners of a tenant. */
  async ownerMobiles(tenantId: string): Promise<string[]> {
    return this.db.run(tenantJobDb(tenantId), (tx) => this.users.ownerMobiles(tx, tenantId));
  }

  async listDevices(userId: string): Promise<DeviceRow[]> {
    return this.db.run({ tenantId: null, userId, role: null }, (tx) => this.sessions.listDevices(tx, userId));
  }

  /** Push messages for this token go to this device and no other one. */
  async setPushToken(
    userId: string,
    deviceId: string,
    token: string,
    platform: 'ANDROID' | 'WEB',
  ): Promise<void> {
    await this.db.run(AUTH_CONTEXT, (tx) =>
      this.sessions.setPushToken(tx, { userId, deviceId, token, platform }),
    );
  }

  /** Where the users are signed in and get push messages, the device used last first. */
  async pushDevices(userIds: readonly string[]): Promise<PushDevice[]> {
    const now = this.clock.now();
    return this.db.run(AUTH_CONTEXT, (tx) => this.sessions.pushDevices(tx, userIds, now));
  }

  /** Firebase no longer knows the token. */
  async forgetPushToken(token: string): Promise<void> {
    await this.db.run(AUTH_CONTEXT, (tx) => this.sessions.forgetPushToken(tx, token));
  }

  /** Revokes the device and its sessions; false when it is not the user's device. */
  async revokeDevice(userId: string, deviceId: string): Promise<boolean> {
    const now = this.clock.now();
    return this.db.run(AUTH_CONTEXT, (tx) => this.sessions.revokeDevice(tx, userId, deviceId, now));
  }
}
