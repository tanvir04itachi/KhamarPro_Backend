import { Module } from '@nestjs/common';

import { APP_CONFIG, type AppConfig } from '../../config/configuration';
import { AuthController } from './controllers/auth.controller';
import { OtpRepository } from './repositories/otp.repository';
import { SessionsRepository } from './repositories/sessions.repository';
import { UsersRepository } from './repositories/users.repository';
import { JWT_KEYS, type JwtKeys, loadJwtKeys } from './security/jwt-keys';
import { AuthService } from './services/auth.service';
import { OtpService } from './services/otp.service';
import { SessionService } from './services/session.service';
import { TokenService } from './services/token.service';

/** OTP login, signup and sessions (B09). Guards, RBAC and the request context follow in B10. */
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
  ],
  exports: [TokenService],
})
export class IdentityModule {}
