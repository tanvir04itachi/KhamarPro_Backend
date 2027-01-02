import { Module } from '@nestjs/common';

import { FarmsModule } from '../farms';
import { IdentityModule } from '../identity';
import { AccessGrantsController } from './controllers/access-grants.controller';
import { InvitationsController } from './controllers/invitations.controller';
import { MeController } from './controllers/me.controller';
import { UsersController } from './controllers/users.controller';
import { GrantsRepository } from './repositories/grants.repository';
import { InvitationsRepository } from './repositories/invitations.repository';
import { MembersRepository } from './repositories/members.repository';
import { GrantsService } from './services/grants.service';
import { InvitationsService } from './services/invitations.service';
import { MeService } from './services/me.service';
import { MembersService } from './services/members.service';

/** Me, team, invitations and consultant access grants (B11; DetailedFolderArchitecture: tenancy/). */
@Module({
  imports: [IdentityModule, FarmsModule],
  controllers: [MeController, UsersController, InvitationsController, AccessGrantsController],
  providers: [
    MembersRepository,
    InvitationsRepository,
    GrantsRepository,
    MeService,
    MembersService,
    InvitationsService,
    GrantsService,
  ],
  exports: [InvitationsService, MembersService],
})
export class TenancyModule {}
