import { Module } from '@nestjs/common';

import { AUTH_PORT } from '../../common/auth';
import { APP_CONFIG, type AppConfig } from '../../config/configuration';
import { AuthController } from './controllers/auth.controller';
import { AccessRepository } from './repositories/access.repository';
import { OtpRepository } from './repositories/otp.repository';
import { RecoveryRepository } from './repositories/recovery.repository';
import { SessionsRepository } from './repositories/sessions.repository';
import { UsersRepository } from './repositories/users.repository';
import { JWT_KEYS, type JwtKeys, loadJwtKeys } from './security/jwt-keys';
import { AccessService } from './services/access.service';
import { AccountsService } from './services/accounts.service';
import { AuthService } from './services/auth.service';
import { LoginCleanup } from './services/login.cleanup';
import { MemberDirectoryService } from './services/member-directory.service';
import { OtpService } from './services/otp.service';
import { RecoveryService } from './services/recovery.service';
import { SessionService } from './services/session.service';
import { TokenService } from './services/token.service';

/**
 * OTP login, signup and sessions (B09); the AuthPort behind the guards and the request context (B10);
 * lockout, recovery codes and the account services the tenancy module uses (B11).
 */
@Module({
  controllers: [AuthController],
  providers: [
    {
      provide: JWT_KEYS,
      inject: [APP_CONFIG],
      useFactory: (config: AppConfig): JwtKeys | null => loadJwtKeys(config),
    },
    OtpRepository,
    UsersRepository,
    SessionsRepository,
    TokenService,
    OtpService,
    SessionService,
    AuthService,
    AccessRepository,
    AccessService,
    RecoveryRepository,
    RecoveryService,
    AccountsService,
    LoginCleanup,
    MemberDirectoryService,
    { provide: AUTH_PORT, useExisting: AccessService },
  ],
  exports: [TokenService, AUTH_PORT, AuthService, AccountsService, MemberDirectoryService, RecoveryService],
})
export class IdentityModule {}
