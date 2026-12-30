import { Injectable, type OnModuleInit } from '@nestjs/common';

import { AUTH_DB_ROLE, TenantPrismaService } from '../../../infrastructure/prisma';
import { CleanupService, daysBefore } from '../../../infrastructure/queue';
import { OtpRepository } from '../repositories/otp.repository';
import { RecoveryRepository } from '../repositories/recovery.repository';

const AUTH_DB = { tenantId: null, userId: null, role: AUTH_DB_ROLE };

/** Login codes and attempts hold phone numbers and addresses; the longest limit looks back one hour. */
@Injectable()
export class LoginCleanup implements OnModuleInit {
  constructor(
    private readonly db: TenantPrismaService,
    private readonly otps: OtpRepository,
    private readonly recovery: RecoveryRepository,
    private readonly cleanup: CleanupService,
  ) {}

  onModuleInit(): void {
    this.cleanup.register('otp_request', (now) =>
      this.db.run(AUTH_DB, (tx) => this.otps.deleteBefore(tx, daysBefore(now, 1))),
    );
    this.cleanup.register('login_attempt', (now) =>
      this.db.run(AUTH_DB, (tx) => this.recovery.deleteAttemptsBefore(tx, daysBefore(now, 1))),
    );
  }
}
