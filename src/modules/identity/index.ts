/** Public API of the identity module (CodingStandards §3: other modules import only from here). */
export { IdentityModule } from './identity.module';
export { TokenService, ACCESS_AUDIENCE, type AccessTokenInput } from './services/token.service';
export { JWT_KEYS, type JwtKeys } from './security/jwt-keys';
export { DATA_OWNERSHIP_VERSION } from './domain/signup.rules';
export {
  AuthService,
  type JoinTenant,
  type JoinSignupInput,
  type LoginResult,
} from './services/auth.service';
export { displayPrefs, type QuietHours } from './domain/display-prefs';
export { MemberDirectoryService, type DirectoryEntry } from './services/member-directory.service';
export { AccountsService, type DeviceRow, type PushDevice } from './services/accounts.service';
export { RecoveryService, type IssuedRecoveryCode } from './services/recovery.service';
export { type TenantSummary } from './repositories/users.repository';
export { randomToken, hashToken } from './security/codes';
export { LoginResponse } from './dto/auth.response';
export { clientPlatform, deliverTokens } from './controllers/auth.controller';
export { toFarmAccess, grantFarmAccess } from './services/access.service';
