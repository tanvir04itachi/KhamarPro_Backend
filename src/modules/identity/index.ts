/** Public API of the identity module (CodingStandards §3: other modules import only from here). */
export { IdentityModule } from './identity.module';
export { TokenService, ACCESS_AUDIENCE, type AccessTokenInput } from './services/token.service';
export { JWT_KEYS, type JwtKeys } from './security/jwt-keys';
export { DATA_OWNERSHIP_VERSION } from './domain/signup.rules';
