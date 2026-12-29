import { Module } from '@nestjs/common';

import { FARM_SCOPE_PORT } from '../../common/auth';
import { SyncModule } from '../sync';
import { FarmsController } from './controllers/farms.controller';
import { UnitsController } from './controllers/units.controller';
import { FarmsRepository } from './repositories/farms.repository';
import { UnitsRepository } from './repositories/units.repository';
import { FarmDirectoryService } from './services/farm-directory.service';
import { FarmsService } from './services/farms.service';
import { UnitCycleService } from './services/unit-cycle.service';
import { UnitsService } from './services/units.service';
import { FarmSyncHandler } from './sync/farm.sync-handler';
import { UnitSyncHandler } from './sync/unit.sync-handler';

/** Farms, units and unit status (B12; DetailedFolderArchitecture: farms/). */
@Module({
  imports: [SyncModule],
  controllers: [FarmsController, UnitsController],
  providers: [
    FarmsRepository,
    UnitsRepository,
    FarmsService,
    UnitsService,
    FarmDirectoryService,
    UnitCycleService,
    FarmSyncHandler,
    UnitSyncHandler,
    { provide: FARM_SCOPE_PORT, useExisting: FarmDirectoryService },
  ],
  exports: [FarmDirectoryService, UnitCycleService, FARM_SCOPE_PORT],
})
export class FarmsModule {}
